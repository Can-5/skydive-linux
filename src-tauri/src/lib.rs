use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewWindowBuilder, WebviewUrl};

mod commands;
mod isolated_agent;
mod permission;
mod plugins;
mod settings;
mod sidecar_ws;
mod apple;

use commands::*;
use isolated_agent::toggle_isolated_mode;
use isolated_agent::IsolatedAgentState;
use permission::PermissionManager;
use plugins::*;
use settings::ModelSettingsState;
use sidecar_ws::{SidecarResponse, SidecarWsBridge};

/// KDE/KWin için Dynamic Island kuralını kwinrulesrc'a YALNIZCA kendi
/// grubumuz olarak yazar (diğer pencerelere/kurallara dokunmaz), sonra
/// KWin'i reconfigure ile haberdar eder. Wayland'da istemci konumlandırma
/// ve always-on-top yok sayıldığı için kural şarttır. Başarısız olursa
/// uygulama yine de çalışır (graceful degradation).
fn write_kwin_island_rule(center_x: i32) {
    let home = match std::env::var("HOME") {
        Ok(h) if !h.is_empty() => h,
        _ => return,
    };
    let path = PathBuf::from(home).join(".config/kwinrulesrc");
    let existing = std::fs::read_to_string(&path).unwrap_or_default();

    // Eski "SkyDive Dynamic Island" grubunu çıkar (idempotent). KWin
    // (Plasma 6) formatı: sayısal grup id'leri + [General] Order;
    // eşleştirme anahtarları `titlematch`/`wmclassmatch` (titlerule YOK —
    // yanlış anahtar başlık koşulunu yok sayıp kuralın ana pencereye de
    // uygulanmasına yol açar, o yüzden yalnızca başlık ile eşleştiriyoruz).
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    let mut current: Option<(String, Vec<String>)> = None;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if let Some(sec) = current.take() {
                sections.push(sec);
            }
            current = Some((trimmed[1..trimmed.len() - 1].to_string(), Vec::new()));
        } else if let Some((_, lines)) = current.as_mut() {
            lines.push(line.to_string());
        }
    }
    if let Some(sec) = current.take() {
        sections.push(sec);
    }

    let mut old_id: Option<String> = None;
    sections.retain(|(id, lines)| {
        let is_ours = lines.iter().any(|l| l.trim() == "Description=SkyDive Dynamic Island");
        if is_ours {
            old_id = Some(id.clone());
        }
        !is_ours
    });

    let next_id = sections
        .iter()
        .filter_map(|(id, _)| id.parse::<u32>().ok())
        .max()
        .map(|m| m + 1)
        .unwrap_or(1);

    // [General] Order listesini güncelle: eski id'yi çıkar, yeniyi ekle.
    for (id, lines) in sections.iter_mut() {
        if id == "General" {
            let mut order: Vec<String> = lines
                .iter()
                .find_map(|l| l.trim().strip_prefix("Order="))
                .map(|v| v.split(',').map(|s| s.trim().to_string()).collect())
                .unwrap_or_default();
            if let Some(old) = &old_id {
                order.retain(|o| o != old);
            }
            order.push(next_id.to_string());
            *lines = vec![format!("Order={}", order.join(","))];
        }
    }
    if !sections.iter().any(|(id, _)| id == "General") {
        sections.push(("General".to_string(), vec![format!("Order={next_id}")]));
    }

    // NOT: Plasma 6'da özellik adları camelCase (keepAbove, allDesktops,
    // skipTaskbar, skipSwitcher); eski küçük harfli adlar yok sayılıyor.
    // Rule anahtarları "<ad>rule" biçiminde dinamik kurulduğu için her iki
    // yazımı da ekliyoruz (bilinmeyen anahtarlar zararsız).
    let rule = format!(
        "Description=SkyDive Dynamic Island\ntitle=Dynamic Island\ntitlematch=1\nposition={},0\npositionrule=2\nsize=560,170\nsizerule=2\nkeepAbove=true\nkeepAboveRule=2\nkeepaboverule=2\nallDesktops=true\nallDesktopsRule=2\nalldesktopsrule=2\nskipTaskbar=true\nskipTaskbarRule=2\nskiptaskbarrule=2\nskipSwitcher=true\nskipSwitcherRule=2\nskipswitcherrule=2",
        center_x
    );
    sections.push((next_id.to_string(), rule.lines().map(|s| s.to_string()).collect()));

    let mut kept: Vec<String> = Vec::new();
    for (id, lines) in &sections {
        kept.push(format!("[{id}]"));
        kept.extend(lines.iter().cloned());
        kept.push(String::new());
    }
    let mut out = kept.join("\n");
    if !out.ends_with('\n') {
        out.push('\n');
    }

    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if std::fs::write(&path, out).is_ok() {
        // KWin'e yeni kuralı bildir (başarısız olursa sessizce geç).
        let _ = std::process::Command::new("gdbus")
            .args([
                "call",
                "--session",
                "--dest",
                "org.kde.KWin",
                "--object-path",
                "/KWin",
                "--method",
                "org.kde.KWin.reconfigure",
            ])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
    }
}

/// KWin scripti ile Dynamic Island penceresini her zaman üstte + tüm
/// masaüstlerinde yapar. kwinrulesrc'taki keepAbove anahtarı Plasma 6'da
/// uygulanmadığı için (konum çalışıyor, keepAbove çalışmıyordu) script
/// yolu kullanılır: yalnızca başlığı "Dynamic Island" olan pencereye
/// dokunur, diğer pencereler etkilenmez. KDE değilse sessizce geçer.
fn install_kwin_island_script(app: &tauri::AppHandle) {
    use tauri::Manager;
    let dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("skydive-island"));
    let _ = std::fs::create_dir_all(&dir);
    let script_path = dir.join("dynamic-island.kwin.js");
    let script = r#"
function applyIsland(w) {
    try {
        if (w.caption === "Dynamic Island") {
            w.keepAbove = true;
            w.onAllDesktops = true;
        }
    } catch (e) {}
}
var wins = workspace.windowList();
for (var i = 0; i < wins.length; i++) applyIsland(wins[i]);
workspace.windowCreated.connect(function(w) { applyIsland(w); });
"#;
    if std::fs::write(&script_path, script).is_err() {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        // Kısa bekleme: pencere haritalandıktan sonra script yükle.
        std::thread::sleep(std::time::Duration::from_millis(400));
        let _ = handle;
        let load = std::process::Command::new("gdbus")
            .args([
                "call",
                "--session",
                "--dest",
                "org.kde.KWin",
                "--object-path",
                "/Scripting",
                "--method",
                "org.kde.kwin.Scripting.loadScript",
                &script_path.to_string_lossy(),
                "skydive-island",
            ])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
        if load.is_ok() {
            let _ = std::process::Command::new("gdbus")
                .args([
                    "call",
                    "--session",
                    "--dest",
                    "org.kde.KWin",
                    "--object-path",
                    "/Scripting",
                    "--method",
                    "org.kde.kwin.Scripting.start",
                ])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status();
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ModelSettingsState::new())
        .manage(PermissionManager::new())
        .manage(Arc::new(SidecarWsBridge::new()))
        .manage(IsolatedAgentState::new(None))
        .invoke_handler(tauri::generate_handler![
            get_permission_level,
            set_permission_level,
            request_permission,
            respond_to_permission,
            capture_screen,
            execute_action,
            send_message,
            toggle_isolated_mode,
            get_model_settings,
            set_model_settings,
            test_model_connection,
            get_system_stats,
            list_directory,
            transcribe_audio,
            // v0.3.0: PC kontrol
            system_power,
            process_list,
            process_kill,
            launch_app,
            open_file,
            open_video,
            // v0.4.1: doğal dil komut ayrıştırıcı (konuşma + yazışma)
            execute_command,
            // v0.4.2: sistem bilgisi — disk, pil, ağ, ses, parlaklık
            get_system_info,
            set_volume,
            get_volume,
            set_brightness,
            get_brightness,
            // v0.4.3: WiFi, bildirim ve sistem güncelleme
            wifi_status,
            wifi_toggle,
            notify,
            system_updates,
            // v0.4.4: 30 yeni özellik
            wifi_networks,
            bluetooth_status,
            bluetooth_toggle,
            bluetooth_devices,
            audio_sinks,
            audio_set_default_sink,
            audio_sources,
            audio_set_default_source,
            audio_volume_sink,
            display_resolutions,
            display_set_resolution,
            display_orientations,
            display_set_orientation,
            screen_lock_timeout,
            set_screen_lock_timeout,
            user_list,
            user_add,
            user_set_password,
            firewall_status,
            firewall_toggle,
            service_list,
            service_start,
            service_stop,
            startup_apps,
            printer_list,
            printer_add,
            printer_test,
            cache_clean,
            trash_empty,
            system_logs,
            // v0.5.0: bot (sidecar) yaşam döngüsü + grup sohbeti
            bot_start,
            bot_stop,
            bot_status,
            chat_with,
            // v0.5.1: MCP + Dahili Tarayıcı + Sistem Özeti
            mcp_list,
            mcp_add,
            mcp_remove,
            mcp_connect,
            browser_navigate,
            browser_get_content,
            get_system_summary,
            // v0.5.1: Plugin/Extension Sistemi
            plugin_list,
            plugin_enable,
            plugin_install,
            plugin_uninstall,
            plugin_reload,
            // v0.5.2: Genişletilmiş PC Kontrolü
            bluetooth_scan,
            bluetooth_connect,
            bluetooth_disconnect,
            bluetooth_pair,
            bluetooth_unpair,
            usb_write,
            sleep_inhibit_start,
            sleep_inhibit_stop,
            wake_on_lan,
            timer_list,
            timer_start,
            timer_stop,
            timer_create,
            mail_send,
            mail_list,
            start_screen_stream,
            stop_screen_stream,
            apple_calendar,
            apple_contacts,
            builtin_command,
            confirm_action,
            open_url,
            list_downloads,
            get_uptime,
            // browser_tab_list, // TODO: webview bağımlılığı
            // browser_tab_create,
            // browser_tab_close,
            // browser_tab_focus,
        ])
        .setup(|app| {
            let window = app.get_webview_window("main").unwrap();
            let _ = window.set_title("SkyDive Linux");

            // Connect to Python sidecar WebSocket.
            let bridge_handle = app.state::<Arc<SidecarWsBridge>>().inner().clone();
            let app_handle = app.app_handle().clone();

            // Register event callback: forward sidecar-initiated messages to frontend.
            let bridge_for_event = bridge_handle.clone();
            let app_handle_for_event = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                bridge_for_event
                    .on_event(Arc::new(move |response: SidecarResponse| {
                        let ah = app_handle_for_event.clone();
                        let action = response.action.clone();
                        let payload = response.data.unwrap_or(serde_json::Value::Null);
                        tauri::async_runtime::spawn(async move {
                            let _ = ah.emit(
                                &format!("sidecar-{}", action),
                                serde_json::json!({ "action": action, "payload": payload }),
                            );
                        });
                    }))
                    .await;
            });

            let bridge_for_connect = bridge_handle.clone();
            let app_handle_for_connect = app.app_handle().clone();
            // Botu (Python sidecar) yoksa kendimiz başlat; varsa dokunma.
            if let Err(e) = crate::commands::spawn_bot(&app_handle_for_connect) {
                eprintln!("Sidecar otomatik başlatılamadı: {e}");
            }
            tauri::async_runtime::spawn(async move {
                // Sidecar WebSocket URL — the Python sidecar exposes this on localhost.
                let ws_url = "ws://127.0.0.1:8765/ws";
                for attempt in 0..6 {
                    match bridge_for_connect.clone().connect(ws_url).await {
                        Ok(()) => break,
                        Err(e) => {
                            eprintln!("Sidecar bağlantı denemesi {} başarısız: {}", attempt + 1, e);
                            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
                        }
                    }
                }

                // Notify frontend that sidecar connection status changed.
                let _ = app_handle_for_connect.emit("sidecar-connected", serde_json::json!({}));

                // Canlı ekran akışını otomatik başlat (konuşurken/yazışırken ekranı görmek için).
                let bridge_for_stream = bridge_handle.clone();
                let app_for_stream = app_handle_for_connect.clone();
                tauri::async_runtime::spawn(async move {
                    // Sidecar bağlantısının hazır olması için kısa bekle.
                    tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                    if let Err(e) = crate::commands::auto_start_screen_stream(app_for_stream, bridge_for_stream).await {
                        eprintln!("Ekran akışı otomatik başlatılamadı: {e}");
                    }
                });
            });

            // KWin kuralı: Wayland'da üstte kalma/konum için şart. Pencere
            // açılmadan ÖNCE yazılır; yalnızca island penceresini etkiler.
            {
                let center_x = match app.primary_monitor() {
                    Ok(Some(m)) => {
                        ((m.size().width as i32 - 560) / 2).max(0)
                    }
                    _ => 680,
                };
                write_kwin_island_rule(center_x);
            }

            // --- Dynamic Island (sıfırdan): üst-ortada, tıklanabilir overlay ---
            // Pencere gizli açılır; konumlandırma, pencere haritalandıktan SONRA
            // fiziksel koordinatlarla birkaç kez denenir (Wayland/KWin ilk
            // konumlandırmayı yok sayabildiği için tekrar şart).
            let island = tauri::WebviewWindowBuilder::new(
                app,
                "dynamic-island",
                WebviewUrl::App("/?island".into()),
            )
            .title("Dynamic Island")
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .transparent(true)
            .decorations(false)
            .skip_taskbar(true)
            .focusable(true)
            .resizable(false)
            .visible(false)
            .inner_size(560.0, 170.0)
            .build()?;
            install_kwin_island_script(&app.app_handle().clone());
            let island_handle = app.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                for _ in 0..6 {
                    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
                    let Some(win) = island_handle.get_webview_window("dynamic-island") else {
                        continue;
                    };
                    if let Ok(Some(monitor)) = island_handle.primary_monitor() {
                        let scale = monitor.scale_factor().max(0.5);
                        let win_w = (560.0 * scale) as i32;
                        let x = ((monitor.size().width as i32 - win_w) / 2).max(0);
                        let _ = win.set_position(tauri::PhysicalPosition::new(x, 0));
                    }
                    // Tauri 2: set_always_on_top not available on WebviewWindow
                    // Configure in tauri.conf.json or use platform-specific code
                    let _ = win.show();
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// Forward sidecar-initiated messages to the frontend as Tauri events.
/// Called by the sidecar WebSocket reader when a message arrives that does
/// not match a pending request (event-style push from the Python sidecar).
pub fn forward_sidecar_event(app_handle: tauri::AppHandle, action: &str, payload: serde_json::Value) {
    let _ = app_handle.emit(
        &format!("sidecar-{}", action),
        serde_json::json!({ "action": action, "payload": payload }),
    );
}
