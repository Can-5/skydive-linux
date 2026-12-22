//! Persisted user settings (model connection).
//!
//! Stored as JSON at `$XDG_CONFIG_HOME/skydive-linux/settings.json`
//! (falling back to `~/.config/skydive-linux/settings.json`). The file is
//! written with serde_json; the API key lives only on disk and in memory —
//! the frontend only ever receives a masked hint, never the full key.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub base_url: String,
    pub model: String,
    pub api_key: String,
    #[serde(default = "default_temperature")]
    pub temperature: f64,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub system_prompt: String,
}

pub fn default_temperature() -> f64 {
    0.7
}

pub fn default_max_tokens() -> u32 {
    1024
}

/// Base URL boş bırakılırsa kullanılan varsayılan yerel Ollama endpoint'i.
/// Böylece kullanıcı yalnızca model adını yazarak sağlayıcı ekleyebilir.
pub const DEFAULT_BASE_URL: &str = "http://127.0.0.1:11434/v1";

pub const DEFAULT_SYSTEM_PROMPT: &str =
    "Sen SkyDive Linux masaüstü ajansın. Kısa, net ve faydalı cevaplar ver. Kullanıcı Türkçe yazıyorsa Türkçe cevap ver.";

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            base_url: String::new(),
            model: String::new(),
            api_key: String::new(),
            temperature: default_temperature(),
            max_tokens: default_max_tokens(),
            system_prompt: String::new(),
        }
    }
}

/// Trim whitespace and any trailing slashes from a base URL, so callers can
/// safely append `/models` or `/chat/completions`.
pub fn normalize_base_url(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

/// Masked hint for a stored API key, e.g. "••••1234". Short keys are fully
/// masked; empty keys produce an empty hint.
pub fn api_key_hint(key: &str) -> String {
    let count = key.chars().count();
    if count == 0 {
        return String::new();
    }
    if count <= 4 {
        return "••••".to_string();
    }
    let tail: String = key.chars().skip(count - 4).collect();
    format!("••••{tail}")
}

impl AppSettings {
    /// Apply a settings update. `api_key: None` keeps the stored key,
    /// `Some("")` clears it, `Some(k)` replaces it.
    pub fn apply(
        &mut self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
        temperature: Option<f64>,
        max_tokens: Option<u32>,
        system_prompt: Option<&str>,
    ) -> Result<(), String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.is_empty()
            && !normalized.starts_with("http://")
            && !normalized.starts_with("https://")
        {
            return Err(format!(
                "Base URL http:// veya https:// ile başlamalı: {normalized}"
            ));
        }
        self.base_url = if normalized.is_empty() {
            DEFAULT_BASE_URL.to_string()
        } else {
            normalized
        };
        self.model = model.trim().to_string();
        if let Some(k) = api_key {
            self.api_key = k.trim().to_string();
        }
        if let Some(t) = temperature {
            self.temperature = t.clamp(0.0, 2.0);
        }
        if let Some(m) = max_tokens {
            self.max_tokens = if m == 0 { 1024 } else { m.min(32000) };
        }
        if let Some(p) = system_prompt {
            self.system_prompt = p.trim().to_string();
        }
        Ok(())
    }

    /// The system prompt to send, falling back to the built-in default
    /// when the user has not customized it.
    pub fn effective_system_prompt(&self) -> &str {
        if self.system_prompt.trim().is_empty() {
            DEFAULT_SYSTEM_PROMPT
        } else {
            &self.system_prompt
        }
    }

    pub fn effective_temperature(&self) -> f64 {
        self.temperature.clamp(0.0, 2.0)
    }

    pub fn effective_max_tokens(&self) -> u32 {
        if self.max_tokens == 0 {
            default_max_tokens()
        } else {
            self.max_tokens
        }
    }

    /// Base URL; boşsa varsayılan yerel Ollama endpoint'i kullanılır.
    pub fn effective_base_url(&self) -> String {
        if self.base_url.trim().is_empty() {
            DEFAULT_BASE_URL.to_string()
        } else {
            normalize_base_url(&self.base_url)
        }
    }

    /// A model is usable when a model name is set (base URL defaults locally).
    pub fn is_model_configured(&self) -> bool {
        !self.model.is_empty()
    }

    pub fn load_from(path: &Path) -> Self {
        match std::fs::read_to_string(path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => Self::default(),
        }
    }

    pub fn save_to(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Ayar klasörü oluşturulamadı: {e}"))?;
        }
        let text = serde_json::to_string_pretty(self)
            .map_err(|e| format!("Ayarlar serileştirilemedi: {e}"))?;
        std::fs::write(path, text).map_err(|e| format!("Ayarlar yazılamadı: {e}"))
    }
}

/// Settings as exposed to the frontend — never includes the full API key.
#[derive(Debug, Clone, Serialize)]
pub struct ModelSettingsView {
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub api_key_hint: String,
    pub temperature: f64,
    pub max_tokens: u32,
    pub system_prompt: String,
}

impl From<&AppSettings> for ModelSettingsView {
    fn from(s: &AppSettings) -> Self {
        Self {
            base_url: s.base_url.clone(),
            model: s.model.clone(),
            has_api_key: !s.api_key.is_empty(),
            api_key_hint: api_key_hint(&s.api_key),
            temperature: s.effective_temperature(),
            max_tokens: s.effective_max_tokens(),
            system_prompt: s.system_prompt.clone(),
        }
    }
}

/// Tauri-managed settings state: in-memory copy backed by the JSON file.
pub struct ModelSettingsState {
    inner: RwLock<AppSettings>,
    path: PathBuf,
}

impl ModelSettingsState {
    pub fn new() -> Self {
        let path = default_config_path();
        Self {
            inner: RwLock::new(AppSettings::load_from(&path)),
            path,
        }
    }

    pub fn snapshot(&self) -> AppSettings {
        self.inner
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn update(
        &self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
        temperature: Option<f64>,
        max_tokens: Option<u32>,
        system_prompt: Option<&str>,
    ) -> Result<AppSettings, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "Ayar kilidi zehirlendi".to_string())?;
        guard.apply(
            base_url,
            model,
            api_key,
            temperature,
            max_tokens,
            system_prompt,
        )?;
        let snap = guard.clone();
        drop(guard);
        snap.save_to(&self.path)?;
        Ok(snap)
    }
}

pub fn default_config_path() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            return PathBuf::from(xdg).join("skydive-linux").join("settings.json");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return PathBuf::from(home)
                .join(".config")
                .join("skydive-linux")
                .join("settings.json");
        }
    }
    PathBuf::from("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_strips_trailing_slashes_and_space() {
        assert_eq!(
            normalize_base_url("  https://api.openai.com/v1///  "),
            "https://api.openai.com/v1"
        );
        assert_eq!(normalize_base_url("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1");
        assert_eq!(normalize_base_url(""), "");
    }

    #[test]
    fn hint_masks_key_but_keeps_last_four() {
        assert_eq!(api_key_hint(""), "");
        assert_eq!(api_key_hint("abc"), "••••");
        assert_eq!(api_key_hint("abcd"), "••••");
        assert_eq!(api_key_hint("sk-secret-1234"), "••••1234");
    }

    #[test]
    fn apply_keeps_key_on_none_and_clears_on_empty() {
        let mut s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "skold".into(),
            ..Default::default()
        };
        s.apply("http://127.0.0.1:11434/v1/", "llama3.1", None, None, None, None)
            .unwrap();
        assert_eq!(s.api_key, "skold");
        assert_eq!(s.base_url, "http://127.0.0.1:11434/v1");
        s.apply("http://127.0.0.1:11434/v1", "llama3.1", Some(""), None, None, None)
            .unwrap();
        assert_eq!(s.api_key, "");
        s.apply(
            "http://127.0.0.1:11434/v1",
            "llama3.1",
            Some("newkey"),
            None,
            None,
            None,
        )
        .unwrap();
        assert_eq!(s.api_key, "newkey");
        s.apply(
            "http://127.0.0.1:11434/v1",
            "llama3.1",
            None,
            Some(1.5),
            Some(2048),
            Some(" Özel prompt "),
        )
        .unwrap();
        assert_eq!(s.temperature, 1.5);
        assert_eq!(s.max_tokens, 2048);
        assert_eq!(s.effective_system_prompt(), "Özel prompt");
    }

    #[test]
    fn apply_rejects_non_http_base_url() {
        let mut s = AppSettings::default();
        assert!(s.apply("api.openai.com/v1", "m", None, None, None, None).is_err());
        assert!(s.apply("", "m", None, None, None, None).is_ok());
        assert!(s.apply("https://example.com/v1", "m", None, None, None, None).is_ok());
    }

    #[test]
    fn save_and_load_roundtrip() {
        let path = std::env::temp_dir().join(format!(
            "skydive-settings-test-{}.json",
            std::process::id()
        ));
        let s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "sk-testkey".into(),
            ..Default::default()
        };
        s.save_to(&path).unwrap();
        let loaded = AppSettings::load_from(&path);
        assert_eq!(loaded.base_url, s.base_url);
        assert_eq!(loaded.model, s.model);
        assert_eq!(loaded.api_key, s.api_key);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn load_missing_file_gives_defaults() {
        let loaded = AppSettings::load_from(Path::new("/nonexistent/skydive/nope.json"));
        assert!(!loaded.is_model_configured());
    }

    #[test]
    fn view_never_exposes_full_key() {
        let s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "sk-verysecret-9876".into(),
            ..Default::default()
        };
        let v = ModelSettingsView::from(&s);
        assert!(v.has_api_key);
        assert_eq!(v.api_key_hint, "••••9876");
        let text = serde_json::to_string(&v).unwrap();
        assert!(!text.contains("verysecret"));
    }

    #[test]
    fn old_json_without_new_fields_uses_defaults() {
        let s: AppSettings = serde_json::from_str(
            r#"{"base_url":"https://api.openai.com/v1","model":"gpt-4o-mini","api_key":"sk-1234"}"#,
        )
        .unwrap();
        assert_eq!(s.effective_temperature(), 0.7);
        assert_eq!(s.effective_max_tokens(), 1024);
        assert_eq!(s.effective_system_prompt(), DEFAULT_SYSTEM_PROMPT);
        assert_eq!(s.api_key, "sk-1234");
    }

    #[test]
    fn apply_clamps_temperature_and_max_tokens() {
        let mut s = AppSettings::default();
        s.apply("", "m", None, Some(9.9), Some(0), None).unwrap();
        assert_eq!(s.temperature, 2.0);
        assert_eq!(s.max_tokens, 1024);
        s.apply("", "m", None, Some(-1.0), Some(999999), None)
            .unwrap();
        assert_eq!(s.temperature, 0.0);
        assert_eq!(s.max_tokens, 32000);
    }
}
