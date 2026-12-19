use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;
use tauri::State;

use crate::permission::{PermissionLevel, PermissionManager};
use crate::settings::{normalize_base_url, AppSettings, ModelSettingsState, ModelSettingsView};
use crate::sidecar_ws::{SidecarMessage, SidecarWsBridge};

/// Request from frontend to execute an action.
#[derive(Debug, Deserialize)]
pub struct ExecuteActionRequest {
    pub action: String,
    pub payload: serde_json::Value,
    pub required_level: Option<String>,
}

/// Response from execute_action.
#[derive(Debug, Serialize)]
pub struct ExecuteActionResponse {
    pub success: bool,
    pub data: Option<serde_json::Value>,
    pub error: Option<String>,
    pub permission_request_id: Option<String>,
}

/// Request from frontend to send a chat message to the agent.
#[derive(Debug, Deserialize)]
pub struct SendMessageRequest {
    pub message: String,
}

/// Response from send_message — includes agent text response and any
/// observed screen state for the frontend to display.
#[derive(Debug, Serialize)]
pub struct SendMessageResponse {
    pub response: String,
    pub actions: Vec<serde_json::Value>,
    pub screen_observation: Option<serde_json::Value>,
}

/// Request to capture the screen.
#[derive(Debug, Deserialize)]
pub struct CaptureScreenRequest {
    pub quality: Option<u8>,
}

/// Response from capture_screen.
#[derive(Debug, Serialize)]
pub struct CaptureScreenResponse {
    pub success: bool,
    pub image_base64: Option<String>,
    pub error: Option<String>,
}

/// Permission request payload sent to frontend for user approval.
#[derive(Debug, Serialize)]
pub struct PermissionRequestPayload {
    pub id: String,
    pub level: String,
    pub action: String,
    pub description: String,
    pub payload: serde_json::Value,
}

/// Tauri command: get the current permission level.
#[tauri::command]
pub async fn get_permission_level(
    permission_mgr: State<'_, PermissionManager>,
) -> Result<String, String> {
    let level = permission_mgr.inner().current_level().await;
    Ok(level.as_str().to_string())
}

/// Tauri command: set the current global permission level ("level1"|"level2"|"level3").
#[tauri::command]
pub async fn set_permission_level(
    permission_mgr: State<'_, PermissionManager>,
    level: String,
) -> Result<String, String> {
    let parsed = PermissionLevel::from_str(&level)
        .ok_or_else(|| format!("invalid permission level: {level}"))?;
    permission_mgr.inner().set_level(parsed).await;
    Ok(parsed.as_str().to_string())
}

/// Tauri command: request permission for an action. Returns a request ID if
/// approval is needed, or an empty ID if already allowed.
#[tauri::command]
pub async fn request_permission(
    permission_mgr: State<'_, PermissionManager>,
    action: String,
    description: String,
    payload: serde_json::Value,
    required_level: Option<String>,
) -> Result<PermissionRequestPayload, String> {
    let level = required_level
        .as_deref()
        .and_then(PermissionLevel::from_str)
        .unwrap_or(PermissionLevel::Level3);

    let check = permission_mgr.inner().check(level).await;
    if check.allowed {
        return Ok(PermissionRequestPayload {
            id: String::new(),
            level: level.as_str().to_string(),
            action,
            description,
            payload,
        });
    }

    let id = permission_mgr
        .inner()
        .request_approval(action.clone(), description.clone(), payload.clone(), level)
        .await;

    Ok(PermissionRequestPayload {
        id,
        level: level.as_str().to_string(),
        action,
        description,
        payload,
    })
}

/// Tauri command: respond to a permission request (approve or deny).
#[tauri::command]
pub async fn respond_to_permission(
    permission_mgr: State<'_, PermissionManager>,
    request_id: String,
    approved: bool,
) -> Result<bool, String> {
    if approved {
        Ok(permission_mgr.inner().approve(&request_id).await)
    } else {
        Ok(permission_mgr.inner().deny(&request_id).await)
    }
}

/// Request to save model settings. `api_key: None` keeps the stored key,
/// `Some("")` clears it.
#[derive(Debug, Deserialize)]
pub struct SaveModelSettingsRequest {
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
}

/// Request to test a model connection. Empty fields fall back to the
/// stored settings.
#[derive(Debug, Deserialize)]
pub struct TestModelConnectionRequest {
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}

/// Result of a model connection test (reported in-band, never as Err).
#[derive(Debug, Serialize)]
pub struct TestConnectionResponse {
    pub ok: bool,
    pub message: String,
    pub models: Vec<String>,
}

fn snippet(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}

/// Tauri command: get the saved model settings (API key masked).
#[tauri::command]
pub async fn get_model_settings(
    settings_state: State<'_, ModelSettingsState>,
) -> Result<ModelSettingsView, String> {
    Ok(ModelSettingsView::from(&settings_state.inner().snapshot()))
}

/// Tauri command: save model settings to disk.
#[tauri::command]
pub async fn set_model_settings(
    settings_state: State<'_, ModelSettingsState>,
    req: SaveModelSettingsRequest,
) -> Result<ModelSettingsView, String> {
    let updated = settings_state
        .inner()
        .update(&req.base_url, &req.model, req.api_key.as_deref())?;
    Ok(ModelSettingsView::from(&updated))
}

/// Tauri command: test the model endpoint by listing its models
/// (`GET {base_url}/models`). Connection problems are reported in-band
/// (`ok: false`) so the UI can show them without a failed invoke.
#[tauri::command]
pub async fn test_model_connection(
    settings_state: State<'_, ModelSettingsState>,
    req: TestModelConnectionRequest,
) -> Result<TestConnectionResponse, String> {
    let stored = settings_state.inner().snapshot();
    let base = match req.base_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(b) => normalize_base_url(b),
        None => normalize_base_url(&stored.base_url),
    };
    let key = match req.api_key.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(k) => k.to_string(),
        None => stored.api_key.clone(),
    };
    if base.is_empty() {
        return Ok(TestConnectionResponse {
            ok: false,
            message: "Base URL boş — önce bir sağlayıcı seç veya URL gir.".to_string(),
            models: vec![],
        });
    }
    if !base.starts_with("http://") && !base.starts_with("https://") {
        return Ok(TestConnectionResponse {
            ok: false,
            message: format!("Base URL http:// veya https:// ile başlamalı: {base}"),
            models: vec![],
        });
    }

    let url = format!("{base}/models");
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            return Ok(TestConnectionResponse {
                ok: false,
                message: format!("HTTP istemcisi kurulamadı: {e}"),
                models: vec![],
            })
        }
    };
    let mut request = client.get(&url);
    if !key.is_empty() {
        request = request.bearer_auth(&key);
    }
    let response = match request.send().await {
        Ok(r) => r,
        Err(e) => {
            return Ok(TestConnectionResponse {
                ok: false,
                message: format!(
                    "Bağlanılamadı ({url}): {e}. Sunucunun çalıştığından emin ol \
                     (Ollama için: ollama serve, LM Studio için: sunucuyu başlat)."
                ),
                models: vec![],
            })
        }
    };
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Ok(TestConnectionResponse {
            ok: false,
            message: format!("HTTP {status} — {}", snippet(&body, 300)),
            models: vec![],
        });
    }
    let value: serde_json::Value = match response.json().await {
        Ok(v) => v,
        Err(e) => {
            return Ok(TestConnectionResponse {
                ok: false,
                message: format!("Cevap JSON olarak okunamadı: {e}"),
                models: vec![],
            })
        }
    };
    let mut models: Vec<String> = Vec::new();
    if let Some(arr) = value.get("data").and_then(|d| d.as_array()) {
        for item in arr.iter().take(50) {
            if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                models.push(id.to_string());
            }
        }
    }
    let message = if models.is_empty() {
        "Bağlantı OK ama model listesi boş döndü.".to_string()
    } else {
        format!("Bağlantı OK — {} model bulundu.", models.len())
    };
    Ok(TestConnectionResponse {
        ok: true,
        message,
        models,
    })
}

/// Call an OpenAI-compatible chat completions endpoint and return the
/// assistant's reply text.
async fn model_chat(settings: &AppSettings, user_message: &str) -> Result<String, String> {
    let url = format!(
        "{}/chat/completions",
        normalize_base_url(&settings.base_url)
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("HTTP istemcisi kurulamadı: {e}"))?;
    let mut request = client.post(&url).json(&serde_json::json!({
        "model": settings.model,
        "messages": [
            {
                "role": "system",
                "content": "Sen SkyDive Linux masaüstü ajansın. Kısa, net ve faydalı cevaplar ver. Kullanıcı Türkçe yazıyorsa Türkçe cevap ver."
            },
            {"role": "user", "content": user_message}
        ]
    }));
    if !settings.api_key.is_empty() {
        request = request.bearer_auth(&settings.api_key);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("Model isteği başarısız ({url}): {e}"))?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!(
            "Model HTTP {status} döndü: {}",
            snippet(&body, 300)
        ));
    }
    let value: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Model cevabı okunamadı: {e}"))?;
    value
        .get("choices")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| {
            format!(
                "Model cevabı parse edilemedi: {}",
                snippet(&value.to_string(), 300)
            )
        })
}

/// Tauri command: capture the screen via sidecar WebSocket.
#[tauri::command]
pub async fn capture_screen(
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    req: CaptureScreenRequest,
) -> Result<CaptureScreenResponse, String> {
    let quality = req.quality.unwrap_or(80);
    let message = SidecarMessage {
        action: "capture_screen".to_string(),
        payload: serde_json::json!({"quality": quality}),
        request_id: None,
    };

    let response = sidecar_bridge.inner().send_and_wait(message, 10).await?;

    Ok(CaptureScreenResponse {
        success: response.success,
        image_base64: response.data.and_then(|d| d.as_str().map(|s| s.to_string())),
        error: response.error,
    })
}

/// Tauri command: execute an action via sidecar WebSocket.
#[tauri::command]
pub async fn execute_action(
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    permission_mgr: State<'_, PermissionManager>,
    req: ExecuteActionRequest,
) -> Result<ExecuteActionResponse, String> {
    let level = req
        .required_level
        .as_deref()
        .and_then(PermissionLevel::from_str)
        .unwrap_or(PermissionLevel::Level1);

    // Check permission before executing.
    let check = permission_mgr.inner().check(level).await;
    if !check.allowed {
        // Create a pending approval request.
        let id = permission_mgr
            .inner()
            .request_approval(
                req.action.clone(),
                format!("Execute action: {}", req.action),
                req.payload.clone(),
                level,
            )
            .await;

        return Ok(ExecuteActionResponse {
            success: false,
            data: None,
            error: Some("permission_required".to_string()),
            permission_request_id: Some(id),
        });
    }

    // Consume any pre-approved token.
    if let Some(ref rid) = req.payload.get("permission_request_id").and_then(|v| v.as_str()) {
        if !permission_mgr.inner().consume_approved(rid).await {
            return Ok(ExecuteActionResponse {
                success: false,
                data: None,
                error: Some("invalid_or_expired_permission_token".to_string()),
                permission_request_id: None,
            });
        }
    }

    let message = SidecarMessage {
        action: req.action.clone(),
        payload: req.payload.clone(),
        request_id: None,
    };

    let response = sidecar_bridge.inner().send_and_wait(message, 30).await?;

    Ok(ExecuteActionResponse {
        success: response.success,
        data: response.data,
        error: response.error,
        permission_request_id: None,
    })
}

/// Tauri command: handle a chat message from the frontend.
/// If a model connection is configured in settings, the reply comes
/// directly from the model endpoint; otherwise falls back to observing
/// the current screen state via the sidecar.
#[tauri::command]
pub async fn send_message(
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    settings_state: State<'_, ModelSettingsState>,
    req: SendMessageRequest,
) -> Result<SendMessageResponse, String> {
    let settings = settings_state.inner().snapshot();
    if settings.is_model_configured() {
        let response = model_chat(&settings, &req.message).await?;
        return Ok(SendMessageResponse {
            response,
            actions: vec![],
            screen_observation: None,
        });
    }

    // Try to observe current screen state via sidecar.
    let screen_observation: Option<serde_json::Value> = sidecar_bridge
        .send_and_wait(
            SidecarMessage {
                action: "vision.observe".to_string(),
                payload: serde_json::json!({}),
                request_id: None,
            },
            10,
        )
        .await
        .ok()
        .and_then(|r| r.data);

    // Build agent response — acknowledges the message and describes what
    // was observed on screen.
    let observation_text = screen_observation
        .as_ref()
        .and_then(|v| v.get("ocr_text").and_then(|t| t.as_str()))
        .unwrap_or("(no screen data available)");

    let response = format!(
        "Mesaj alındı: \"{}\". Mevcut ekrandaki metin: {}",
        req.message, observation_text
    );

    Ok(SendMessageResponse {
        response,
        actions: vec![],
        screen_observation,
    })
}


