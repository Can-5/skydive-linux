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
            tauri::async_runtime::spawn(async move {
                // Sidecar WebSocket URL — the Python sidecar exposes this on localhost.
                let ws_url = "ws://127.0.0.1:8765/ws";
                if let Err(e) = bridge_for_connect.connect(ws_url).await {
                    eprintln!("Failed to connect to sidecar WebSocket: {}", e);
                }

                // Notify frontend that sidecar connection status changed.
                let _ = app_handle_for_connect.emit("sidecar-connected", serde_json::json!({}));
            });

            // --- Dynamic Island: ekranın üst-ortasında, tıklanabilir/odaklanabilir overlay ---
            let island_w = 560.0;
            let (island_x, island_y) = app
                .primary_monitor()
                .ok()
                .flatten()
                .map(|m| {
                    let logical_w = m.size().width as f64 / m.scale_factor();
                    (((logical_w - island_w) / 2.0).max(0.0), 8.0)
                })
                .unwrap_or((0.0, 8.0));
            let island = tauri::WebviewWindowBuilder::new(
                app,
                "dynamic-island",
                WebviewUrl::App("/?island".into()),
            )
            .always_on_top(true)
            .transparent(true)
            .decorations(false)
            .skip_taskbar(true)
            .focusable(true)
            .resizable(false)
            .inner_size(island_w, 170.0)
            .position(island_x, island_y)
            .build()?;
            let _ = island.show();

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
