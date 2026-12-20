use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;
use url::Url;

/// Message sent from Rust core to Python sidecar.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarMessage {
    pub action: String,
    pub payload: serde_json::Value,
    pub request_id: Option<String>,
}

/// Message received from Python sidecar.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SidecarResponse {
    pub action: String,
    pub request_id: Option<String>,
    pub success: bool,
    pub data: Option<serde_json::Value>,
    pub error: Option<String>,
}

/// Manages the WebSocket connection to the Python sidecar.
pub struct SidecarWsBridge {
    /// Sender for messages to the sidecar (wrapped in Arc for cheap cloning across tasks).
    tx: Arc<RwLock<Option<mpsc::UnboundedSender<SidecarMessage>>>>,
    /// Pending responses keyed by request ID (wrapped in Arc for cheap cloning).
    pending: Arc<RwLock<HashMap<String, mpsc::UnboundedSender<SidecarResponse>>>>,
    /// Optional callback for sidecar-initiated messages (event-style pushes
    /// that don't match a pending request).
    on_event: Arc<RwLock<Option<Arc<dyn Fn(SidecarResponse) + Send + Sync>>>>,
}

impl SidecarWsBridge {
    pub fn new() -> Self {
        Self {
            tx: Arc::new(RwLock::new(None)),
            pending: Arc::new(RwLock::new(HashMap::new())),
            on_event: Arc::new(RwLock::new(None)),
        }
    }

    /// Register a callback for sidecar-initiated event messages.
    pub async fn on_event(
        self: Arc<Self>,
        cb: Arc<dyn Fn(SidecarResponse) + Send + Sync>,
    ) {
        *self.on_event.write().await = Some(cb);
    }

    /// Connect to the Python sidecar WebSocket at the given URL.
    pub async fn connect(self: Arc<Self>, url: &str) -> Result<(), String> {
        let ws_url = Url::parse(url).map_err(|e| format!("invalid WebSocket URL: {}", e))?;
        let (ws_stream, _) = connect_async(ws_url)
            .await
            .map_err(|e| format!("failed to connect to sidecar: {}", e))?;

        let (mut write, mut read) = ws_stream.split();
        let bridge_clone = self.clone();

        // Spawn reader task.
        let reader_bridge = bridge_clone.clone();
        tokio::spawn(async move {
            while let Some(Ok(msg)) = read.next().await {
                if let Message::Text(text) = msg {
                    if let Ok(response) = serde_json::from_str::<SidecarResponse>(&text) {
                        // First try to route to a pending send_and_wait caller.
                        let matched = {
                            let pending_map = reader_bridge.pending.read().await;
                            if let Some(ref rid) = response.request_id {
                                if let Some(sender) = pending_map.get(rid) {
                                    let _ = sender.send(response.clone());
                                    true
                                } else {
                                    false
                                }
                            } else {
                                false
                            }
                        };

                        // If no pending caller matched, dispatch to event callback.
                        if !matched {
                            let event_cb = reader_bridge.on_event.read().await;
                            if let Some(cb) = event_cb.as_ref() {
                                cb(response.clone());
                            }
                        }
                    }
                }
            }
        });

        // Spawn writer task.
        let mut rx = {
            let mut tx_guard = bridge_clone.tx.write().await;
            let (tx_channel, rx_channel) = mpsc::unbounded_channel();
            *tx_guard = Some(tx_channel);
            rx_channel
        };

        tokio::spawn(async move {
            while let Some(msg) = rx.recv().await {
                let text = serde_json::to_string(&msg).unwrap_or_default();
                if let Err(_) = write.send(Message::Text(text)).await {
                    break;
                }
            }
        });

        Ok(())
    }

    /// Send a message to the sidecar and wait for a response.
    pub async fn send_and_wait(
        &self,
        mut message: SidecarMessage,
        timeout_secs: u64,
    ) -> Result<SidecarResponse, String> {
        let (response_tx, mut response_rx) = mpsc::unbounded_channel();
        let request_id = message
            .request_id
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        message.request_id = Some(request_id.clone());

        {
            let mut pending = self.pending.write().await;
            pending.insert(request_id.clone(), response_tx);
        }

        let tx_guard = self.tx.read().await;
        let tx = tx_guard
            .as_ref()
            .ok_or_else(|| "sidecar not connected".to_string())?;
        tx.send(message).map_err(|e| format!("failed to send: {}", e))?;
        drop(tx_guard);

        // Wait for response with timeout.
        let result = tokio::time::timeout(
            std::time::Duration::from_secs(timeout_secs),
            response_rx.recv(),
        )
        .await;

        match result {
            Ok(Some(response)) => Ok(response),
            Ok(None) => Err("response channel closed".to_string()),
            Err(_) => {
                // Timeout — clean up pending entry.
                self.pending.write().await.remove(&request_id);
                Err(format!("timeout waiting for sidecar response ({}s)", timeout_secs))
            }
        }
    }

    /// Send a fire-and-forget message to the sidecar.
    pub async fn send(&self, message: SidecarMessage) -> Result<(), String> {
        let tx_guard = self.tx.read().await;
        let tx = tx_guard
            .as_ref()
            .ok_or_else(|| "sidecar not connected".to_string())?;
        tx.send(message).map_err(|e| format!("failed to send: {}", e))?;
        Ok(())
    }
}

impl Default for SidecarWsBridge {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn message_serialization() {
        let msg = SidecarMessage {
            action: "capture_screen".to_string(),
            payload: serde_json::json!({"quality": 80}),
            request_id: Some("req-123".to_string()),
        };
        let json = serde_json::to_string(&msg).unwrap();
        let parsed: SidecarMessage = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.action, "capture_screen");
        assert_eq!(parsed.request_id, Some("req-123".to_string()));
    }
}
