use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, Manager, WebviewWindowBuilder, WebviewUrl};

mod commands;
mod isolated_agent;
mod permission;
mod settings;
mod sidecar_ws;

use commands::*;
use isolated_agent::toggle_isolated_mode;
use isolated_agent::IsolatedAgentState;
use permission::PermissionManager;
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

    // Eski "SkyDive Dynamic Island" grubunu çıkar (idempotent).
    let mut kept: Vec<String> = Vec::new();
    let mut skip = false;
    for line in existing.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            skip = false;
        }
        if trimmed == "Description=SkyDive Dynamic Island" {
            skip = true;
            continue;
        }
        if !skip {
            kept.push(line.to_string());
        }
    }

    let rule = format!(
        "[{}]\nDescription=SkyDive Dynamic Island\ntype=1\nwindowtypes=1\ntitle=Dynamic Island\ntitlerule=2\nwmclass=skydive-core\nwmclassrule=1\nposition={},0\npositionrule=2\nsize=560,170\nsizerule=2\nkeepabove=true\nkeepaboverule=2\nalldesktops=true\nalldesktopsrule=2\nskiptaskbar=true\nskiptaskbarrule=2\nskipswitcher=true\nskipswitcherrule=2\n",
        uuid::Uuid::new_v4(),
        center_x
    );
    let mut out = kept.join("\n");
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(&rule);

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
                    let _ = win.set_always_on_top(true);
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
