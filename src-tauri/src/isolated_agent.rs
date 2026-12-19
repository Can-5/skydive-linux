//! Isolated `skydive-agent` user mode bridge.
//!
//! Connects to the Python sidecar running as the `skydive-agent` Linux user
//! via UNIX domain socket at /run/user/$(id -u skydive-agent)/skydive-agent.sock.
//! Provides a fallback to main-user mode if the socket is unavailable.

use std::sync::Arc;
use tokio::sync::RwLock;
use tokio::net::UnixStream;

/// Path to the UNIX domain socket for the skydive-agent sidecar.
/// Defaults to /run/skydive-agent/skydive.sock (matches Python isolated_ws.py).
const DEFAULT_SOCKET_PATH: &str = "/run/skydive-agent/skydive.sock";

/// State for isolated agent mode.
pub struct IsolatedAgentState {
    /// Whether isolated mode is enabled.
    enabled: RwLock<bool>,
    /// Socket path for the skydive-agent sidecar.
    socket_path: RwLock<String>,
    /// Connected UnixStream (None if not connected).
    stream: RwLock<Option<Arc<UnixStream>>>,
}

impl IsolatedAgentState {
    pub fn new(socket_path: Option<String>) -> Arc<Self> {
        Arc::new(Self {
            enabled: RwLock::new(false),
            socket_path: RwLock::new(socket_path.unwrap_or_else(|| DEFAULT_SOCKET_PATH.to_string())),
            stream: RwLock::new(None),
        })
    }

    /// Enable isolated mode. Attempts to connect to the UNIX socket.
    pub async fn enable(&self) -> Result<bool, String> {
        let path = self.socket_path.read().await.clone();
        match UnixStream::connect(&path).await {
            Ok(stream) => {
                *self.stream.write().await = Some(Arc::new(stream));
                *self.enabled.write().await = true;
                Ok(true)
            }
            Err(e) => {
                // Socket unavailable — fall back to main user mode.
                *self.enabled.write().await = false;
                Err(format!("skydive-agent socket unavailable ({}), falling back to main user mode", e))
            }
        }
    }

    /// Disable isolated mode.
    pub async fn disable(&self) {
        *self.stream.write().await = None;
        *self.enabled.write().await = false;
    }

    /// Check if isolated mode is active.
    pub async fn is_enabled(&self) -> bool {
        *self.enabled.read().await
    }

    /// Get the socket path.
    pub async fn socket_path(&self) -> String {
        self.socket_path.read().await.clone()
    }
}

impl Default for IsolatedAgentState {
    fn default() -> Self {
        Self {
            enabled: RwLock::new(false),
            socket_path: RwLock::new(DEFAULT_SOCKET_PATH.to_string()),
            stream: RwLock::new(None),
        }
    }
}

/// Toggle isolated mode on or off.
/// Returns the new state (enabled/disabled) and a message.
#[tauri::command]
pub async fn toggle_isolated_mode(
    state: tauri::State<'_, Arc<IsolatedAgentState>>,
    enable: bool,
) -> Result<bool, String> {
    if enable {
        state.inner().enable().await
    } else {
        state.inner().disable().await;
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn default_is_disabled() {
        let state = IsolatedAgentState::new(None);
        assert!(!state.is_enabled().await);
    }

    #[tokio::test]
    async fn disable_sets_false() {
        let state = IsolatedAgentState::new(None);
        state.disable().await;
        assert!(!state.is_enabled().await);
    }

    #[tokio::test]
    async fn socket_path_default() {
        let state = IsolatedAgentState::new(None);
        assert!(!state.socket_path().await.is_empty());
    }
}
