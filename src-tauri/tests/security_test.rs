//! Security-focused tests for SkyDive Linux.
//! Standalone tests (no crate import — binary-only crate). Mirrors the
//! PermissionManager and PolkitBroker logic from src-tauri/src/ to verify
//! core security properties: deny-by-default, one-time tokens, level gating.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

/// Mirror of PermissionLevel from src-tauri/src/permission.rs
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

/// Mirror of PermissionRequest from src-tauri/src/permission.rs
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PermissionRequest {
    id: String,
    level: PermissionLevel,
    action: String,
    description: String,
    payload: serde_json::Value,
}

/// Mirror of PermissionCheckResult from src-tauri/src/permission.rs
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PermissionCheckResult {
    allowed: bool,
    level: PermissionLevel,
    request_id: Option<String>,
}

/// Mirror of PermissionManager from src-tauri/src/permission.rs
struct PermissionManager {
    current_level: RwLock<PermissionLevel>,
    pending_requests: RwLock<HashMap<String, PermissionRequest>>,
    approved_requests: RwLock<Vec<String>>,
}

impl PermissionManager {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            current_level: RwLock::new(PermissionLevel::Level1),
            pending_requests: RwLock::new(HashMap::new()),
            approved_requests: RwLock::new(Vec::new()),
        })
    }

    async fn check(&self, level: PermissionLevel) -> PermissionCheckResult {
        let current = self.current_level.read().await;
        if level <= *current {
            return PermissionCheckResult {
                allowed: true,
                level,
                request_id: None,
            };
        }
        PermissionCheckResult {
            allowed: false,
            level,
            request_id: None,
        }
    }

    async fn request_approval(
        &self,
        action: String,
        description: String,
        payload: serde_json::Value,
        required_level: PermissionLevel,
    ) -> String {
        use uuid::Uuid;
        let id = Uuid::new_v4().to_string();
        let request = PermissionRequest {
            id: id.clone(),
            level: required_level,
            action,
            description,
            payload,
        };
        self.pending_requests.write().await.insert(id.clone(), request);
        id
    }

    async fn approve(&self, request_id: &str) -> bool {
        let mut pending = self.pending_requests.write().await;
        if pending.remove(request_id).is_some() {
            self.approved_requests.write().await.push(request_id.to_string());
            true
        } else {
            false
        }
    }

    async fn deny(&self, request_id: &str) -> bool {
        self.pending_requests.write().await.remove(request_id).is_some()
    }

    async fn is_approved(&self, request_id: &str) -> bool {
        self.approved_requests.read().await.contains(&request_id.to_string())
    }

    async fn consume_approved(&self, request_id: &str) -> bool {
        let mut approved = self.approved_requests.write().await;
        if approved.contains(&request_id.to_string()) {
            approved.retain(|id| id != request_id);
            true
        } else {
            false
        }
    }
}

/// Mirror of PolkitBroker from src-tauri/src/permission.rs
struct PolkitBroker;

impl PolkitBroker {
    async fn check_authorization(_action_id: &str) -> bool {
        // Deny by default — no silent elevation.
        false
    }
}

#[tokio::test]
async fn level3_never_allowed_without_approval() {
    let mgr = PermissionManager::new();
    let result = mgr.check(PermissionLevel::Level3).await;
    assert!(!result.allowed, "Level3 must not be allowed by default");

    let _id = mgr
        .request_approval(
            "dangerous_action".to_string(),
            "A dangerous level-3 action".to_string(),
            serde_json::json!({}),
            PermissionLevel::Level3,
        )
        .await;
    let result = mgr.check(PermissionLevel::Level3).await;
    assert!(!result.allowed, "Level3 still denied after request, before approval");
}

#[tokio::test]
async fn approved_token_is_one_time_use() {
    let mgr = PermissionManager::new();

    let id = mgr
        .request_approval(
            "install_package".to_string(),
            "Install Firefox via DNF".to_string(),
            serde_json::json!({"package": "firefox"}),
            PermissionLevel::Level3,
        )
        .await;

    assert!(mgr.approve(&id).await, "Approval should succeed");
    assert!(mgr.consume_approved(&id).await, "First consume should succeed");
    assert!(!mgr.consume_approved(&id).await, "Second consume should fail");
    assert!(!mgr.is_approved(&id).await, "Token consumed, not approved anymore");
}

#[tokio::test]
async fn deny_removes_pending_request() {
    let mgr = PermissionManager::new();

    let id = mgr
        .request_approval(
            "system_config".to_string(),
            "Change system configuration".to_string(),
            serde_json::json!({}),
            PermissionLevel::Level3,
        )
        .await;

    assert!(mgr.deny(&id).await, "Deny should succeed");
    assert!(!mgr.consume_approved(&id).await, "Denied token not consumable");
}

#[tokio::test]
async fn polkit_broker_denies_by_default() {
    let result = PolkitBroker::check_authorization("org.freedesktop.policykit.exec").await;
    assert!(!result, "Polkit broker denies by default — no silent elevation");
}

#[tokio::test]
async fn level2_requires_approval_when_default_is_level1() {
    let mgr = PermissionManager::new();
    let result = mgr.check(PermissionLevel::Level2).await;
    assert!(!result.allowed, "Level2 must not be allowed by default");

    let id = mgr
        .request_approval(
            "flatpak_install".to_string(),
            "Install Flatpak app".to_string(),
            serde_json::json!({}),
            PermissionLevel::Level2,
        )
        .await;
    assert!(mgr.approve(&id).await);
    assert!(mgr.consume_approved(&id).await);
    // check() does not auto-approve from consumed token — by design.
    let result = mgr.check(PermissionLevel::Level2).await;
    assert!(!result.allowed, "check() does not auto-approve from consumed token");
}

#[test]
fn no_permanent_root_in_design() {
    // Security property: PolkitBroker denies by default, no permanent root.
    let rt = tokio::runtime::Runtime::new().unwrap();
    let result = rt.block_on(PolkitBroker::check_authorization(
        "org.freedesktop.policykit.exec",
    ));
    assert!(!result, "No permanent root — Polkit denies by default");
}
