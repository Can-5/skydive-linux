use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

/// Permission levels as defined in the design doc.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Serialize, Deserialize)]
pub enum PermissionLevel {
    /// Level 1: Normal — app launch, web browsing, file read, desktop use, normal commands.
    Level1,
    /// Level 2: Advanced — user-level software install, Flatpak, config changes, user services.
    Level2,
    /// Level 3: Administrator — sudo, DNF system install, system config, SELinux, bootloader, firewall — requires explicit approval.
    Level3,
}

impl Default for PermissionLevel {
    fn default() -> Self {
        PermissionLevel::Level1
    }
}

impl PermissionLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            PermissionLevel::Level1 => "level1",
            PermissionLevel::Level2 => "level2",
            PermissionLevel::Level3 => "level3",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "level1" => Some(PermissionLevel::Level1),
            "level2" => Some(PermissionLevel::Level2),
            "level3" => Some(PermissionLevel::Level3),
            _ => None,
        }
    }
}

/// A permission request awaiting user approval.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionRequest {
    pub id: String,
    pub level: PermissionLevel,
    pub action: String,
    pub description: String,
    pub payload: serde_json::Value,
}

/// Result of a permission check.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PermissionCheckResult {
    pub allowed: bool,
    pub level: PermissionLevel,
    pub request_id: Option<String>,
}

/// Manages permission levels and approval flow.
pub struct PermissionManager {
    /// Current global permission level (Level1 by default).
    current_level: RwLock<PermissionLevel>,
    /// Pending approval requests keyed by request ID.
    pending_requests: RwLock<HashMap<String, PermissionRequest>>,
    /// Approved request IDs (one-time tokens).
    approved_requests: RwLock<Vec<String>>,
}

impl PermissionManager {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            current_level: RwLock::new(PermissionLevel::default()),
            pending_requests: RwLock::new(HashMap::new()),
            approved_requests: RwLock::new(Vec::new()),
        })
    }

    /// Check whether an action at the given level is allowed without approval.
    pub async fn check(&self, level: PermissionLevel) -> PermissionCheckResult {
        let current = self.current_level.read().await;

        if level <= *current {
            return PermissionCheckResult {
                allowed: true,
                level,
                request_id: None,
            };
        }

        // Level above current — requires approval.
        PermissionCheckResult {
            allowed: false,
            level,
            request_id: None,
        }
    }

    /// Create a pending approval request for a level-3 (or higher-than-current) action.
    pub async fn request_approval(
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

    /// Approve a pending request by ID. Returns true if the request existed and was approved.
    pub async fn approve(&self, request_id: &str) -> bool {
        let mut pending = self.pending_requests.write().await;
        if pending.remove(request_id).is_some() {
            self.approved_requests.write().await.push(request_id.to_string());
            true
        } else {
            false
        }
    }

    /// Deny a pending request by ID. Returns true if the request existed and was denied.
    pub async fn deny(&self, request_id: &str) -> bool {
        self.pending_requests.write().await.remove(request_id).is_some()
    }

    /// Check whether a request ID has been pre-approved (one-time token).
    pub async fn is_approved(&self, request_id: &str) -> bool {
        self.approved_requests.read().await.contains(&request_id.to_string())
    }

    /// Consume an approved request ID (one-time use).
    pub async fn consume_approved(&self, request_id: &str) -> bool {
        let mut approved = self.approved_requests.write().await;
        if approved.contains(&request_id.to_string()) {
            approved.retain(|id| id != request_id);
            true
        } else {
            false
        }
    }

    /// Get the current permission level.
    pub async fn current_level(&self) -> PermissionLevel {
        *self.current_level.read().await
    }

    /// Set the current global permission level (user-chosen in the UI).
    pub async fn set_level(&self, level: PermissionLevel) {
        *self.current_level.write().await = level;
    }
}

impl Default for PermissionManager {
    fn default() -> Self {
        PermissionManager {
            current_level: RwLock::new(PermissionLevel::default()),
            pending_requests: RwLock::new(HashMap::new()),
            approved_requests: RwLock::new(Vec::new()),
        }
    }
}

/// Polkit broker wrapper — checks whether the current user is authorized for
/// a Polkit action. On SELinux Enforcing Fedora, this delegates to pkcheck.
pub struct PolkitBroker;

impl PolkitBroker {
    /// Check Polkit authorization for the given action ID.
    /// Returns true if authorized, false otherwise.
    pub async fn check_authorization(action_id: &str) -> bool {
        // In production, this would call `pkcheck --action-id <action_id>`
        // and evaluate the exit code. For now, return false (deny by default)
        // so level-3 actions always require explicit user approval via the
        // frontend modal flow.
        let _ = action_id;
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn level1_allowed_by_default() {
        let mgr = PermissionManager::new();
        let result = mgr.check(PermissionLevel::Level1).await;
        assert!(result.allowed);
        assert_eq!(result.level, PermissionLevel::Level1);
    }

    #[tokio::test]
    async fn level3_requires_approval() {
        let mgr = PermissionManager::new();
        let result = mgr.check(PermissionLevel::Level3).await;
        assert!(!result.allowed);
        assert_eq!(result.level, PermissionLevel::Level3);
    }

    #[tokio::test]
    async fn request_approval_creates_pending() {
        let mgr = PermissionManager::new();
        let id = mgr
            .request_approval(
                "install_package".to_string(),
                "Install Firefox via DNF".to_string(),
                serde_json::json!({"package": "firefox"}),
                PermissionLevel::Level3,
            )
            .await;
        assert!(!id.is_empty());

        // After request, check should still deny until approved.
        let result = mgr.check(PermissionLevel::Level3).await;
        assert!(!result.allowed);

        // Approve the request.
        assert!(mgr.approve(&id).await);

        // Consume the approved token.
        assert!(mgr.consume_approved(&id).await);
        assert!(!mgr.is_approved(&id).await); // consumed, one-time
    }

    #[tokio::test]
    async fn set_level_changes_what_is_allowed() {
        let mgr = PermissionManager::new();
        // Level3 not allowed at default Level1.
        assert!(!mgr.check(PermissionLevel::Level3).await.allowed);
        // Raising the level allows it without approval.
        mgr.set_level(PermissionLevel::Level3).await;
        assert_eq!(mgr.current_level().await, PermissionLevel::Level3);
        assert!(mgr.check(PermissionLevel::Level3).await.allowed);
        // Lowering back to Level1 denies it again.
        mgr.set_level(PermissionLevel::Level1).await;
        assert!(!mgr.check(PermissionLevel::Level3).await.allowed);
    }

    #[tokio::test]
    async fn deny_removes_pending() {
        let mgr = PermissionManager::new();
        let id = mgr
            .request_approval(
                "action".to_string(),
                "desc".to_string(),
                serde_json::json!({}),
                PermissionLevel::Level2,
            )
            .await;
        assert!(mgr.deny(&id).await);
        assert!(!mgr.is_approved(&id).await);
    }
}
