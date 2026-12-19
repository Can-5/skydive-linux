//! End-to-end flow smoke test for SkyDive Linux.
//! Standalone tests that verify serde_json message schemas and basic types
//! used across the Rust <-> Python sidecar boundary. No crate imports needed
//! because this is a binary-only crate (no [lib] target).

use serde::{Deserialize, Serialize};

// Mirror of SidecarMessage in src-tauri/src/sidecar_ws.rs
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SidecarMessage {
    action: String,
    payload: serde_json::Value,
    request_id: Option<String>,
}

// Mirror of SidecarResponse in src-tauri/src/sidecar_ws.rs
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SidecarResponse {
    action: String,
    request_id: Option<String>,
    success: bool,
    data: Option<serde_json::Value>,
    error: Option<String>,
}

// Mirror of PermissionLevel in src-tauri/src/permission.rs
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Serialize, Deserialize)]
enum PermissionLevel {
    Level1,
    Level2,
    Level3,
}

impl PermissionLevel {
    fn as_str(&self) -> &'static str {
        match self {
            PermissionLevel::Level1 => "level1",
            PermissionLevel::Level2 => "level2",
            PermissionLevel::Level3 => "level3",
        }
    }
}

#[test]
fn sidecar_message_roundtrip() {
    let msg = SidecarMessage {
        action: "vision.observe".to_string(),
        payload: serde_json::json!({}),
        request_id: None,
    };
    let json = serde_json::to_string(&msg).unwrap();
    let parsed: SidecarMessage = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed.action, "vision.observe");
    assert_eq!(parsed.request_id, None);
}

#[test]
fn sidecar_response_roundtrip() {
    let resp = SidecarResponse {
        action: "capture_screen".to_string(),
        request_id: Some("req-1".to_string()),
        success: true,
        data: Some(serde_json::json!({"image": "base64"})),
        error: None,
    };
    let json = serde_json::to_string(&resp).unwrap();
    let parsed: SidecarResponse = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed.action, "capture_screen");
    assert_eq!(parsed.request_id, Some("req-1".to_string()));
    assert!(parsed.success);
    assert!(parsed.data.is_some());
    assert!(parsed.error.is_none());
}

#[test]
fn permission_level_ordering() {
    assert!(PermissionLevel::Level1 < PermissionLevel::Level2);
    assert!(PermissionLevel::Level2 < PermissionLevel::Level3);
    assert!(PermissionLevel::Level1 < PermissionLevel::Level3);
}

#[test]
fn permission_level_as_str() {
    assert_eq!(PermissionLevel::Level1.as_str(), "level1");
    assert_eq!(PermissionLevel::Level2.as_str(), "level2");
    assert_eq!(PermissionLevel::Level3.as_str(), "level3");
}

#[test]
fn send_message_response_schema() {
    #[derive(Debug, Serialize, Deserialize)]
    struct SendMessageResponse {
        response: String,
        actions: Vec<serde_json::Value>,
        screen_observation: Option<serde_json::Value>,
    }

    let resp = SendMessageResponse {
        response: "Mesaj alındı: \"merhaba\"".to_string(),
        actions: vec![],
        screen_observation: Some(serde_json::json!({"ocr_text": "deneme"})),
    };
    let json = serde_json::to_string(&resp).unwrap();
    let parsed: SendMessageResponse = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed.response, "Mesaj alındı: \"merhaba\"");
    assert_eq!(parsed.actions.len(), 0);
    assert!(parsed.screen_observation.is_some());
}

#[test]
fn execute_action_request_schema() {
    #[derive(Debug, Deserialize)]
    struct ExecuteActionRequest {
        action: String,
        payload: serde_json::Value,
        required_level: Option<String>,
    }

    let req: ExecuteActionRequest = serde_json::from_str(
        r#"{"action": "executor.launch_app", "payload": {"app_name": "firefox"}, "required_level": "level2"}"#,
    )
    .unwrap();
    assert_eq!(req.action, "executor.launch_app");
    assert_eq!(req.required_level, Some("level2".to_string()));
}

#[test]
fn permission_request_payload_schema() {
    #[derive(Debug, Serialize, Deserialize)]
    struct PermissionRequestPayload {
        id: String,
        level: String,
        action: String,
        description: String,
        payload: serde_json::Value,
    }

    let payload = PermissionRequestPayload {
        id: "uuid-123".to_string(),
        level: "level3".to_string(),
        action: "executor.run_command".to_string(),
        description: "Install Firefox via DNF".to_string(),
        payload: serde_json::json!({"command": "dnf install firefox"}),
    };
    let json = serde_json::to_string(&payload).unwrap();
    let parsed: PermissionRequestPayload = serde_json::from_str(&json).unwrap();
    assert_eq!(parsed.level, "level3");
    assert_eq!(parsed.action, "executor.run_command");
}
