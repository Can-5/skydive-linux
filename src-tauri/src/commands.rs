use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::State;

use crate::permission::{PermissionLevel, PermissionManager};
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
/// Captures current screen state via sidecar, returns agent response.
#[tauri::command]
pub async fn send_message(
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    req: SendMessageRequest,
) -> Result<SendMessageResponse, String> {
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


