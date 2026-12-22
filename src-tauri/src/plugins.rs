// Plugin/Extension Sistemi (Rust dyn lib + JS manifest)
// ------------------------------------------------------------
// Manifest dosyası: plugin.json (isim, sürüm, yazar, açıklama, entrypoint, izinler)
// Rust tarafı: .so/.dylib/.dll yükler (libloading), init/command/register hook'larını çağırır
// JS tarafı: frontend/src/plugins/*.js dosyaları (manifest entrypoint)
// Yükleme: <app_cache>/plugins/<plugin_id>/plugin.json + .so + js dosyaları

use libloading::{Library, Symbol};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Manager};

/// Plugin manifest dosyası yapısı
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,                 // benzersiz kimlik (örn: "com.example.myplugin")
    pub name: String,               // görünen isim
    pub version: String,            // semver
    pub author: String,             // yazar
    pub description: String,        // açıklama
    pub entrypoint_rust: Option<String>, // .so içindeki init fonksiyon adı (varsayılan: "plugin_init")
    pub entrypoint_js: Option<String>,   // frontend JS dosyası (örn: "plugin.js")
    pub permissions: Vec<String>,   // izin listesi: "fs.read", "fs.write", "net.http", "shell.exec", "settings.read", "settings.write"
    pub min_app_version: Option<String>, // minimum SkyDive sürümü
    pub homepage: Option<String>,   // plugin sayfası
    pub repository: Option<String>, // kaynak kod deposu
}

/// Yüklenmiş plugin çalışma zamanı bilgisi
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedPlugin {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub loaded_at: u64,
    pub rust_loaded: bool,
    pub js_loaded: bool,
    pub error: Option<String>,
}

/// Rust plugin arayüzü — .so dosyası bu fonksiyonları export etmelidir
#[repr(C)]
pub struct PluginVTable {
    pub version: u32,                           // arayüz sürümü (1)
    pub init: unsafe extern "C" fn() -> i32,    // 0=başarılı, !=0=hata
    pub shutdown: unsafe extern "C" fn() -> i32,
    pub name: unsafe extern "C" fn() -> *const std::os::raw::c_char,
    pub description: unsafe extern "C" fn() -> *const std::os::raw::c_char,
    pub commands: unsafe extern "C" fn(*const std::os::raw::c_char) -> *const std::os::raw::c_char, // JSON komut listesi
    pub handle_command: unsafe extern "C" fn(*const std::os::raw::c_char) -> *const std::os::raw::c_char, // JSON isteği -> JSON cevabı
}

static PLUGIN_REGISTRY: OnceLock<Arc<Mutex<PluginRegistry>>> = OnceLock::new();

/// Plugin kayıt defteri
pub struct PluginRegistry {
    pub plugins: HashMap<String, LoadedPlugin>,
    pub rust_libs: HashMap<String, Library>, // plugin_id -> Library
    pub app_handle: Option<AppHandle>,
    pub plugins_dir: PathBuf,
}

impl PluginRegistry {
    pub fn global() -> &'static Arc<Mutex<PluginRegistry>> {
        PLUGIN_REGISTRY.get_or_init(|| Arc::new(Mutex::new(PluginRegistry {
            plugins: HashMap::new(),
            rust_libs: HashMap::new(),
            app_handle: None,
            plugins_dir: PathBuf::new(),
        })))
    }

    pub fn init(app: &AppHandle) -> Result<(), String> {
        let cache = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("cache dizini: {e}"))?
            .join("plugins");
        fs::create_dir_all(&cache).map_err(|e| format!("plugins dizini: {e}"))?;

        let mut reg = Self::global().lock().map_err(|_| "registry kilidi zehirlendi".to_string())?;
        reg.app_handle = Some(app.clone());
        reg.plugins_dir = cache;

        // Diskten manifestları oku
        for entry in fs::read_dir(&reg.plugins_dir).map_err(|e| format!("plugins dizini okunamadı: {e}"))? {
            let entry = entry.map_err(|e| format!("girdi: {e}"))?;
            let path = entry.path();
            if path.is_dir() {
                let manifest_path = path.join("plugin.json");
                if manifest_path.is_file() {
                    if let Ok(text) = fs::read_to_string(&manifest_path) {
                        if let Ok(manifest) = serde_json::from_str::<PluginManifest>(&text) {
                            let loaded = LoadedPlugin {
                                manifest: manifest.clone(),
                                enabled: true,
                                loaded_at: std::time::SystemTime::now()
                                    .duration_since(std::time::UNIX_EPOCH)
                                    .unwrap_or_default()
                                    .as_secs(),
                                rust_loaded: false,
                                js_loaded: false,
                                error: None,
                            };
                            reg.plugins.insert(manifest.id.clone(), loaded);
                        }
                    }
                }
            }
        }
        Ok(())
    }

    /// Plugin'i yükle (Rust .so + JS frontend)
    pub fn load_plugin(&mut self, plugin_id: &str) -> Result<(), String> {
        // Önce plugin verilerini kopyala (borrow checker için)
        let (enabled, rust_entry, js_entry, manifest) = {
            let plugin = self.plugins.get(plugin_id)
                .ok_or_else(|| format!("plugin bulunamadı: {plugin_id}"))?;
            (
                plugin.enabled,
                plugin.manifest.entrypoint_rust.clone(),
                plugin.manifest.entrypoint_js.clone(),
                plugin.manifest.clone(),
            )
        };

        if !enabled {
            return Err("plugin devre dışı".to_string());
        }

        // Rust .so yükle
        if let Some(rust_entry) = rust_entry {
            let lib_name = format!("lib{}.so", plugin_id.replace('.', "_"));
            let lib_path = self.plugins_dir.join(&plugin_id).join(&lib_name);
            if lib_path.is_file() {
                let lib = unsafe { Library::new(&lib_path) }.map_err(|e| format!("library yükle: {e}"))?;
                // init sembolünü bul
                let init_fn: Symbol<unsafe extern "C" fn() -> i32> = unsafe {
                    lib.get(rust_entry.as_bytes())
                }.map_err(|e| format!("init sembolü yok: {e}"))?;
                let ret = unsafe { init_fn() };
                if ret != 0 {
                    return Err(format!("plugin init başarısız: kod {ret}"));
                }
                self.rust_libs.insert(plugin_id.to_string(), lib);
            }
        }

        // JS dosyası kopyala (frontend dev modunda public/plugins/ altına)
        if let Some(js_entry) = js_entry {
            let src = self.plugins_dir.join(&plugin_id).join(&js_entry);
            if src.is_file() {
                if let Some(app) = &self.app_handle {
                    if let Ok(res_dir) = app.path().resource_dir() {
                        let dst_dir = res_dir.join("plugins").join(&plugin_id);
                        fs::create_dir_all(&dst_dir).ok();
                        let dst = dst_dir.join(&js_entry);
                        fs::copy(&src, &dst).ok();
                    }
                }
            }
        }

        // Güncelle
        if let Some(p) = self.plugins.get_mut(plugin_id) {
            p.rust_loaded = manifest.entrypoint_rust.is_some();
            p.js_loaded = manifest.entrypoint_js.is_some();
            p.error = None;
        }
        Ok(())
    }

    /// Plugin'i devre dışı bırak
    pub fn unload_plugin(&mut self, plugin_id: &str) -> Result<(), String> {
        if let Some(lib) = self.rust_libs.remove(plugin_id) {
            // shutdown çağır
            let shutdown_fn: Result<Symbol<unsafe extern "C" fn() -> i32>, _> = unsafe { lib.get(b"plugin_shutdown") };
            if let Ok(init_fn) = shutdown_fn {
                let _ = unsafe { init_fn() };
            }
            drop(lib);
        }
        if let Some(p) = self.plugins.get_mut(plugin_id) {
            p.rust_loaded = false;
            p.js_loaded = false;
        }
        Ok(())
    }

    /// Plugin'i etkinleştir/devre dışı bırak
    pub fn set_enabled(&mut self, plugin_id: &str, enabled: bool) -> Result<(), String> {
        let mut plugin = self.plugins.get_mut(plugin_id)
            .ok_or_else(|| format!("plugin bulunamadı: {plugin_id}"))?;
        if plugin.enabled == enabled {
            return Ok(());
        }
        plugin.enabled = enabled;
        if enabled {
            self.load_plugin(plugin_id)?;
        } else {
            self.unload_plugin(plugin_id)?;
        }
        Ok(())
    }

    /// Plugin listesini al
    pub fn list_plugins(&self) -> Vec<LoadedPlugin> {
        self.plugins.values().cloned().collect()
    }

    /// Manifest ile yeni plugin kaydet (diskten kurulum)
    pub fn install_plugin(&mut self, manifest: PluginManifest, rust_lib: Option<Vec<u8>>, js_file: Option<(String, Vec<u8>)>) -> Result<(), String> {
        let plugin_dir = self.plugins_dir.join(&manifest.id);
        fs::create_dir_all(&plugin_dir).map_err(|e| format!("plugin dizini: {e}"))?;

        // Manifest yaz
        let manifest_path = plugin_dir.join("plugin.json");
        fs::write(&manifest_path, serde_json::to_string_pretty(&manifest).map_err(|e| format!("manifest serileştirme: {e}"))?)
            .map_err(|e| format!("manifest yaz: {e}"))?;

        // Rust .so varsa yaz
        if let Some(bytes) = rust_lib {
            let lib_name = format!("lib{}.so", manifest.id.replace('.', "_"));
            let lib_path = plugin_dir.join(&lib_name);
            fs::write(&lib_path, bytes).map_err(|e| format!("library yaz: {e}"))?;
        }

        // JS dosyası varsa yaz
        if let Some((name, bytes)) = js_file {
            let js_path = plugin_dir.join(&name);
            fs::write(&js_path, bytes).map_err(|e| format!("js yaz: {e}"))?;
        }

        // Registry'e ekle
        let loaded = LoadedPlugin {
            manifest: manifest.clone(),
            enabled: true,
            loaded_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
            rust_loaded: false,
            js_loaded: false,
            error: None,
        };
        self.plugins.insert(manifest.id.clone(), loaded);
        self.load_plugin(&manifest.id)?;
        Ok(())
    }

    /// Plugin kaldır
    pub fn uninstall_plugin(&mut self, plugin_id: &str) -> Result<(), String> {
        self.unload_plugin(plugin_id)?;
        self.plugins.remove(plugin_id);
        let plugin_dir = self.plugins_dir.join(plugin_id);
        if plugin_dir.is_dir() {
            fs::remove_dir_all(&plugin_dir).map_err(|e| format!("plugin sil: {e}"))?;
        }
        Ok(())
    }
}

// --- Tauri Komutları ---

#[derive(Debug, Deserialize)]
pub struct InstallPluginRequest {
    pub manifest: PluginManifest,
    pub rust_lib_base64: Option<String>,
    pub js_file_base64: Option<String>,
    pub js_filename: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PluginActionResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn plugin_list() -> Result<Vec<LoadedPlugin>, String> {
    let reg = PluginRegistry::global().lock().map_err(|_| "kilit")?;
    Ok(reg.list_plugins())
}

#[tauri::command]
pub async fn plugin_enable(plugin_id: String, enable: bool) -> Result<PluginActionResponse, String> {
    let mut reg = PluginRegistry::global().lock().map_err(|_| "kilit")?;
    reg.set_enabled(&plugin_id, enable)?;
    Ok(PluginActionResponse { success: true, error: None })
}

#[tauri::command]
pub async fn plugin_install(req: InstallPluginRequest) -> Result<PluginActionResponse, String> {
    let mut reg = PluginRegistry::global().lock().map_err(|_| "kilit")?;
    let rust_lib = req.rust_lib_base64.map(|s| base64_decode(&s)).transpose()?;
    let js_file = req.js_file_base64.zip(req.js_filename).map(|(s, n)| (n, base64_decode(&s).unwrap()));
    reg.install_plugin(req.manifest, rust_lib, js_file)?;
    Ok(PluginActionResponse { success: true, error: None })
}

#[tauri::command]
pub async fn plugin_uninstall(plugin_id: String) -> Result<PluginActionResponse, String> {
    let mut reg = PluginRegistry::global().lock().map_err(|_| "kilit")?;
    reg.uninstall_plugin(&plugin_id)?;
    Ok(PluginActionResponse { success: true, error: None })
}

#[tauri::command]
pub async fn plugin_reload(plugin_id: String) -> Result<PluginActionResponse, String> {
    let mut reg = PluginRegistry::global().lock().map_err(|_| "kilit")?;
    reg.unload_plugin(&plugin_id)?;
    reg.load_plugin(&plugin_id)?;
    Ok(PluginActionResponse { success: true, error: None })
}

fn base64_decode(s: &str) -> Result<Vec<u8>, String> {
    use base64::{Engine as _, engine::general_purpose};
    general_purpose::STANDARD.decode(s).map_err(|e| format!("base64: {e}"))
}