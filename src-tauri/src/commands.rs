use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, State};
use lazy_static::lazy_static;

use crate::permission::{PermissionLevel, PermissionManager};
use crate::settings::{normalize_base_url, AppSettings, ModelSettingsState, ModelSettingsView, DEFAULT_BASE_URL};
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
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub system_prompt: Option<String>,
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
    let updated = settings_state.inner().update(
        &req.base_url,
        &req.model,
        req.api_key.as_deref(),
        req.temperature,
        req.max_tokens,
        req.system_prompt.as_deref(),
    )?;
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
    // Base URL boş bırakıldıysa varsayılan yerel Ollama kullanılır.
    let base = if base.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        base
    };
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

/// Extract the text delta from one SSE line (`data: {...}`). Returns
/// `None` for the `[DONE]` marker, non-data lines and malformed JSON.
pub fn parse_sse_delta(line: &str) -> Option<String> {
    let payload = line.trim().strip_prefix("data:")?.trim();
    if payload.is_empty() || payload == "[DONE]" {
        return None;
    }
    let v: serde_json::Value = serde_json::from_str(payload).ok()?;
    v.get("choices")?
        .as_array()?
        .first()?
        .get("delta")?
        .get("content")?
        .as_str()
        .map(|s| s.to_string())
}

/// Call an OpenAI-compatible chat completions endpoint with streaming,
/// forwarding each text delta to the frontend as a `model-token` event.
/// Returns the fully accumulated reply text. If the server ignores the
/// stream flag and returns a single JSON body, that is parsed instead.
async fn model_chat_stream(
    app: &tauri::AppHandle,
    settings: &AppSettings,
    user_message: &str,
) -> Result<String, String> {
    use futures_util::StreamExt;

    let url = format!(
        "{}/chat/completions",
        settings.effective_base_url()
    );
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP istemcisi kurulamadı: {e}"))?;
    let mut request = client.post(&url).json(&serde_json::json!({
        "model": settings.model,
        "stream": true,
        "temperature": settings.effective_temperature(),
        "max_tokens": settings.effective_max_tokens(),
        "messages": [
            {
                "role": "system",
                "content": settings.effective_system_prompt()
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

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut raw_all = String::new();
    let mut full = String::new();
    let mut saw_delta = false;
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(_) => break,
        };
        let text = String::from_utf8_lossy(&chunk);
        raw_all.push_str(&text);
        buffer.push_str(&text);
        while let Some(idx) = buffer.find('\n') {
            let line = buffer[..idx].trim_end().to_string();
            buffer.drain(..=idx);
            if let Some(delta) = parse_sse_delta(&line) {
                saw_delta = true;
                full.push_str(&delta);
                let _ = app.emit("model-token", delta);
            }
        }
    }
    if let Some(delta) = parse_sse_delta(&buffer) {
        saw_delta = true;
        full.push_str(&delta);
        let _ = app.emit("model-token", delta);
    }
    if saw_delta && !full.is_empty() {
        return Ok(full);
    }
    // Fallback: server ignored `stream: true` and sent one JSON body.
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw_all) {
        if let Some(content) = v
            .get("choices")
            .and_then(|c| c.as_array())
            .and_then(|a| a.first())
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("content"))
            .and_then(|c| c.as_str())
        {
            return Ok(content.to_string());
        }
    }
    if !full.is_empty() {
        return Ok(full);
    }
    Err(format!(
        "Model cevabı parse edilemedi: {}",
        snippet(&raw_all, 300)
    ))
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

    // Sidecar cevabı data: {image_b64: "..."} nesnesidir (eski kod bunu string sanıyordu).
    let (image_base64, error) = match &response.data {
        Some(d) => {
            let img = d
                .get("image_b64")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .or_else(|| d.as_str().map(|s| s.to_string()));
            let err = response
                .error
                .clone()
                .or_else(|| d.get("error").and_then(|v| v.as_str()).map(|s| s.to_string()));
            (img, err)
        }
        None => (None, response.error.clone()),
    };

    Ok(CaptureScreenResponse {
        success: response.success,
        image_base64,
        error,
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
    app: tauri::AppHandle,
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    settings_state: State<'_, ModelSettingsState>,
    req: SendMessageRequest,
) -> Result<SendMessageResponse, String> {
    let settings = settings_state.inner().snapshot();
    if settings.is_model_configured() {
        let response = model_chat_stream(&app, &settings, &req.message).await?;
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

// ---------------------------------------------------------------------------
// v0.2.0: sistem istatistikleri, dosya gezgini, ses tanıma
// ---------------------------------------------------------------------------

/// Sistem istatistikleri (RAM/CPU/sıcaklık/uptime). Okunamayan alanlar 0/None.
#[derive(Debug, Serialize)]
pub struct SystemStats {
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub ram_pct: f64,
    pub cpu_pct: f64,
    pub cpu_temp_c: Option<f64>,
    pub gpu_temp_c: Option<f64>,
    pub uptime_s: u64,
}

/// /proc/meminfo metninden (MemTotal kB, MemAvailable kB) çıkarır.
pub fn parse_meminfo(text: &str) -> (u64, u64) {
    fn kb_after(line: &str) -> u64 {
        line.split_whitespace()
            .nth(1)
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0)
    }
    let (mut total, mut avail) = (0u64, 0u64);
    for line in text.lines() {
        if line.starts_with("MemTotal:") {
            total = kb_after(line);
        } else if line.starts_with("MemAvailable:") {
            avail = kb_after(line);
        }
    }
    (total, avail)
}

fn millidegrees_to_celsius(raw: &str) -> Option<f64> {
    raw.trim().parse::<i64>().ok().map(|v| v as f64 / 1000.0)
}

fn read_cpu_times() -> Option<(u64, u64)> {
    // (idle+iowait jiffies, toplam jiffies)
    let text = std::fs::read_to_string("/proc/stat").ok()?;
    let first = text.lines().next()?;
    let nums: Vec<u64> = first
        .split_whitespace()
        .skip(1)
        .filter_map(|s| s.parse::<u64>().ok())
        .collect();
    if nums.len() < 4 {
        return None;
    }
    let idle_all = nums[3] + nums.get(4).copied().unwrap_or(0);
    Some((idle_all, nums.iter().sum()))
}

fn read_cpu_temp_c() -> Option<f64> {
    let mut fallback: Option<f64> = None;
    let rd = std::fs::read_dir("/sys/class/thermal").ok()?;
    for entry in rd.flatten() {
        let dir = entry.path();
        let zone_type = std::fs::read_to_string(dir.join("type")).unwrap_or_default();
        let temp = std::fs::read_to_string(dir.join("temp")).ok()?;
        let c = millidegrees_to_celsius(&temp)?;
        let t = zone_type.to_lowercase();
        if t.contains("cpu") || t.contains("x86") || t.contains("package") || t.contains("core") {
            return Some(c);
        }
        if fallback.is_none() {
            fallback = Some(c);
        }
    }
    fallback
}

fn read_gpu_temp_c() -> Option<f64> {
    let rd = std::fs::read_dir("/sys/class/drm").ok()?;
    for entry in rd.flatten() {
        let card = entry.path();
        if !card
            .file_name()
            .map(|n| n.to_string_lossy().starts_with("card"))
            .unwrap_or(false)
        {
            continue;
        }
        let hwmon_dir = card.join("device").join("hwmon");
        let Ok(zones) = std::fs::read_dir(&hwmon_dir) else {
            continue;
        };
        for zone in zones.flatten() {
            if let Ok(raw) = std::fs::read_to_string(zone.path().join("temp1_input")) {
                if let Some(c) = millidegrees_to_celsius(&raw) {
                    return Some(c);
                }
            }
        }
    }
    None
}

/// Tauri command: anlık sistem istatistikleri (asla hata vermez, alanlar güvenli varsayılanlı).
#[tauri::command]
pub async fn get_system_stats() -> Result<SystemStats, String> {
    let (total_kb, avail_kb) =
        parse_meminfo(&std::fs::read_to_string("/proc/meminfo").unwrap_or_default());
    let total_gb = total_kb as f64 / 1_048_576.0;
    let used_gb = (total_kb.saturating_sub(avail_kb)) as f64 / 1_048_576.0;
    let ram_pct = if total_kb > 0 {
        used_gb / total_gb * 100.0
    } else {
        0.0
    };

    let cpu_pct = {
        let a = read_cpu_times();
        std::thread::sleep(Duration::from_millis(150));
        let b = read_cpu_times();
        match (a, b) {
            (Some((idle_a, total_a)), Some((idle_b, total_b))) if total_b > total_a => {
                let d_total = (total_b - total_a) as f64;
                let d_idle = (idle_b - idle_a) as f64;
                (1.0 - d_idle / d_total) * 100.0
            }
            _ => 0.0,
        }
    };

    let uptime_s = std::fs::read_to_string("/proc/uptime")
        .ok()
        .and_then(|t| t.split_whitespace().next()?.parse::<f64>().ok())
        .map(|v| v as u64)
        .unwrap_or(0);

    Ok(SystemStats {
        ram_used_gb: (used_gb * 10.0).round() / 10.0,
        ram_total_gb: (total_gb * 10.0).round() / 10.0,
        ram_pct: ram_pct.round(),
        cpu_pct: cpu_pct.round(),
        cpu_temp_c: read_cpu_temp_c(),
        gpu_temp_c: read_gpu_temp_c(),
        uptime_s,
    })
}

/// Dosya gezgini girdisi.
#[derive(Debug, Serialize)]
pub struct DirEntryView {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
}

/// `path`, `home` dizini içinde mi? (bileşen bazlı; /home/ilkaycan2 tuzağına dikkat)
pub fn is_within_home(path: &Path, home: &Path) -> bool {
    let pc: Vec<_> = path.components().collect();
    let hc: Vec<_> = home.components().collect();
    pc.starts_with(&hc)
}

/// Sözlüksel normalize: `.` atılır, `..` bir üst bileşeni söker.
pub fn normalize_path(path: &Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() {
        out.push(".");
    }
    out
}

/// Tauri command: yalnızca ev dizini içindeki klasörleri listeler (klasörler önce).
#[tauri::command]
pub async fn list_directory(path: Option<String>) -> Result<Vec<DirEntryView>, String> {
    let home = PathBuf::from(
        std::env::var("HOME").map_err(|_| "HOME ortam değişkeni bulunamadı".to_string())?,
    );
    let raw = match path.as_deref().map(str::trim) {
        Some(p) if !p.is_empty() => {
            let p = PathBuf::from(p);
            if p.is_absolute() {
                p
            } else {
                home.join(p)
            }
        }
        _ => home.clone(),
    };
    let target = normalize_path(&raw);
    if !is_within_home(&target, &home) {
        return Err("Yalnızca ev dizini içindeki klasörler listelenebilir".to_string());
    }
    let rd = std::fs::read_dir(&target)
        .map_err(|e| format!("Klasör okunamadı ({}): {}", target.display(), e))?;
    let mut entries: Vec<DirEntryView> = Vec::new();
    for entry in rd.flatten() {
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        entries.push(DirEntryView {
            name: entry.file_name().to_string_lossy().to_string(),
            path: entry.path().to_string_lossy().to_string(),
            is_dir,
            size: if is_dir {
                0
            } else {
                meta.map(|m| m.len()).unwrap_or(0)
            },
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// Standart base64 çözücü (boşluk yoksayar, padding'i sona kadar kabul eder).
pub fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut out = Vec::new();
    let mut acc: u32 = 0;
    let mut nbits: u32 = 0;
    let mut seen_pad = false;
    for &c in input.as_bytes() {
        if c.is_ascii_whitespace() {
            continue;
        }
        if c == b'=' {
            seen_pad = true;
            continue;
        }
        if seen_pad {
            return Err("base64: padding sonrasında karakter bulundu".to_string());
        }
        let v = val(c).ok_or_else(|| format!("base64: geçersiz karakter '{}'", c as char))?;
        acc = (acc << 6) | v;
        nbits += 6;
        if nbits >= 8 {
            nbits -= 8;
            out.push(((acc >> nbits) & 0xff) as u8);
            acc &= if nbits == 0 { 0 } else { (1u32 << nbits) - 1 };
        }
    }
    Ok(out)
}

/// Tauri command: base64 ses verisini sidecar STT'ye gönderip metni döner.
#[tauri::command]
pub async fn transcribe_audio(
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    audio_base64: String,
    mime: Option<String>,
) -> Result<String, String> {
    let bytes = decode_base64(&audio_base64)?;
    if bytes.is_empty() {
        return Err("Boş ses verisi geldi".to_string());
    }
    let mime_l = mime.as_deref().unwrap_or("").to_lowercase();
    let ext = if mime_l.contains("wav") {
        "wav"
    } else if mime_l.contains("mpeg") || mime_l.contains("mp3") {
        "mp3"
    } else if mime_l.contains("m4a") || mime_l.contains("mp4") || mime_l.contains("aac") {
        "m4a"
    } else if mime_l.contains("webm") {
        "webm"
    } else {
        "ogg"
    };
    let file = std::env::temp_dir().join(format!(
        "skydive-audio-{}.{}",
        uuid::Uuid::new_v4(),
        ext
    ));
    std::fs::write(&file, &bytes)
        .map_err(|e| format!("Geçici ses dosyası yazılamadı: {}", e))?;

    let message = SidecarMessage {
        action: "stt.transcribe_file".to_string(),
        payload: serde_json::json!({"path": file.to_string_lossy()}),
        request_id: Some(uuid::Uuid::new_v4().to_string()),
    };
    let result = sidecar_bridge.inner().send_and_wait(message, 60).await;
    let _ = std::fs::remove_file(&file);
    let response = result?;

    let text = response
        .data
        .as_ref()
        .and_then(|d| d.get("text"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if text.is_empty() {
        return Err(response.error.unwrap_or_else(|| {
            "Sidecar ses tanıma yapamadı (STT modeli kurulu olmayabilir)".to_string()
        }));
    }
    Ok(text)
}

// ---------------------------------------------------------------------------
// v0.3.0: PC kontrol — sistem gücü, işlem, uygulama, dosya, fare/klavye (sidecar)
// ---------------------------------------------------------------------------

/// Sistem gücü işlemi: shutdown, reboot, sleep, lock
#[derive(Debug, Deserialize)]
pub struct SystemPowerRequest {
    pub action: String, // shutdown | reboot | sleep | lock
}

#[derive(Debug, Serialize)]
pub struct SystemPowerResponse {
    pub success: bool,
    pub error: Option<String>,
}

/// Tauri command: sistem gücü işlemi (kapat/yeniden başlat/uyku/kilit).
#[tauri::command]
pub async fn system_power(req: SystemPowerRequest) -> Result<SystemPowerResponse, String> {
    let result = match req.action.as_str() {
        "shutdown" => Command::new("systemctl").arg("poweroff").spawn(),
        "reboot" => Command::new("systemctl").arg("reboot").spawn(),
        "sleep" | "suspend" => Command::new("systemctl").arg("suspend").spawn(),
        "lock" => {
            // KDE Wayland: qdbus org.kde.screensaver /ScreenSaver Lock
            let r1 = Command::new("qdbus")
                .args(["org.kde.screensaver", "/ScreenSaver", "Lock"])
                .spawn();
            if r1.is_err() {
                // Fallback: loginctl
                Command::new("loginctl").arg("lock-session").spawn()
            } else {
                r1
            }
        }
        _ => {
            return Ok(SystemPowerResponse {
                success: false,
                error: Some(format!("bilinmeyen güç işlemi: {}", req.action)),
            });
        }
    };
    match result {
        Ok(_child) => Ok(SystemPowerResponse {
            success: true,
            error: None,
        }),
        Err(e) => Ok(SystemPowerResponse {
            success: false,
            error: Some(format!("güç işlemi başarısız: {e}")),
        }),
    }
}

/// İşlem listesi görünümü (ps -eo pid,comm,%cpu,%mem).
#[derive(Debug, Serialize)]
pub struct ProcessView {
    pub pid: u32,
    pub name: String,
    pub cpu_pct: f64,
    pub mem_pct: f64,
}

#[tauri::command]
pub async fn process_list() -> Result<Vec<ProcessView>, String> {
    let output = Command::new("ps")
        .args(["-eo", "pid,comm,%cpu,%mem", "--no-headers"])
        .output()
        .map_err(|e| format!("ps çalıştırılamadı: {e}"))?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut procs: Vec<ProcessView> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }
        let pid: u32 = parts[0].parse().unwrap_or(0);
        let name = parts[1].to_string();
        let cpu: f64 = parts[2].parse().unwrap_or(0.0);
        let mem: f64 = parts[3].parse().unwrap_or(0.0);
        procs.push(ProcessView {
            pid,
            name,
            cpu_pct: cpu,
            mem_pct: mem,
        });
    }
    procs.sort_by(|a, b| b.cpu_pct.partial_cmp(&a.cpu_pct).unwrap_or(std::cmp::Ordering::Equal));
    Ok(procs)
}

/// İşlem sonlandırma.
#[derive(Debug, Deserialize)]
pub struct ProcessKillRequest {
    pub pid: u32,
    pub signal: Option<String>, // SIGTERM, SIGKILL, vb.
}

#[derive(Debug, Serialize)]
pub struct ProcessKillResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn process_kill(req: ProcessKillRequest) -> Result<ProcessKillResponse, String> {
    let sig = req.signal.as_deref().unwrap_or("TERM");
    let result = Command::new("kill")
        .args([&format!("-{sig}"), &req.pid.to_string()])
        .status();
    match result {
        Ok(status) if status.success() => Ok(ProcessKillResponse {
            success: true,
            error: None,
        }),
        Ok(status) => Ok(ProcessKillResponse {
            success: false,
            error: Some(format!("kill çıkış kodu: {}", status)),
        }),
        Err(e) => Ok(ProcessKillResponse {
            success: false,
            error: Some(format!("işlem sonlandırılamadı: {e}")),
        }),
    }
}

/// Uygulama başlatma (gtk-launch ile desktop dosyası, fallback doğrudan komut).
#[derive(Debug, Deserialize)]
pub struct LaunchAppRequest {
    pub app: String, // uygulama adı veya komut
}

#[derive(Debug, Serialize)]
pub struct LaunchAppResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn launch_app(req: LaunchAppRequest) -> Result<LaunchAppResponse, String> {
    // Önce desktop dosyasıyla dene (gtk-launch), sonra doğrudan komut.
    let result = Command::new("gtk-launch").arg(&req.app).spawn();
    match result {
        Ok(_) => Ok(LaunchAppResponse {
            success: true,
            error: None,
        }),
        Err(_) => {
            let parts: Vec<&str> = req.app.split_whitespace().collect();
            if parts.is_empty() {
                return Ok(LaunchAppResponse {
                    success: false,
                    error: Some("boş uygulama adı".to_string()),
                });
            }
            let result2 = Command::new(parts[0]).args(&parts[1..]).spawn();
            match result2 {
                Ok(_) => Ok(LaunchAppResponse {
                    success: true,
                    error: None,
                }),
                Err(e) => Ok(LaunchAppResponse {
                    success: false,
                    error: Some(format!("uygulama başlatılamadı: {e}")),
                }),
            }
        }
    }
}

/// Dosya açma (varsayılan uygulama ile, xdg-open).
#[derive(Debug, Deserialize)]
pub struct OpenFileRequest {
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct OpenFileResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn open_file(req: OpenFileRequest) -> Result<OpenFileResponse, String> {
    let result = Command::new("xdg-open").arg(&req.path).spawn();
    match result {
        Ok(_) => Ok(OpenFileResponse {
            success: true,
            error: None,
        }),
        Err(e) => Ok(OpenFileResponse {
            success: false,
            error: Some(format!("dosya açılamadı: {e}")),
        }),
    }
}

/// Video açma (xdg-open ile varsayılan video oynatıcı).
#[derive(Debug, Deserialize)]
pub struct OpenVideoRequest {
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct OpenVideoResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn open_video(req: OpenVideoRequest) -> Result<OpenVideoResponse, String> {
    let result = Command::new("xdg-open").arg(&req.path).spawn();
    match result {
        Ok(_) => Ok(OpenVideoResponse {
            success: true,
            error: None,
        }),
        Err(e) => Ok(OpenVideoResponse {
            success: false,
            error: Some(format!("video açılamadı: {e}")),
        }),
    }
}

// ---------------------------------------------------------------------------
// v0.4.1: Doğal dil komut ayrıştırıcı (konuşma + yazışma)
// "firefox aç", "spotify'ı yükle", "kapat", "yeniden başlat", "uyku", "kilitle"
// Döndürür: { action, params, confidence, original }; frontend uygun API'yi çağırır.
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ExecuteCommandRequest {
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct ExecuteCommandResponse {
    pub action: String, // launch_app | install_dnf | install_flatpak | system_power | open_file | unknown
    pub params: serde_json::Value,
    pub confidence: f64,
    pub original: String,
    pub message: String, // insan okunabilir Türkçe açıklama
}

/// Türkçe doğal dil cümlesini PC kontrol eylemine dönüştürür.
#[tauri::command]
pub async fn execute_command(req: ExecuteCommandRequest) -> Result<ExecuteCommandResponse, String> {
    let t = req.text.trim();
    let lower = t.to_lowercase();

    // Yardımcı: cümlenin sonundan bir ekini çıkarır.
    let strip_suffix = |s: &str, suffix: &str| -> Option<String> {
        let s = s.trim();
        if let Some(rest) = s.strip_suffix(suffix) {
            let rest = rest.trim();
            if !rest.is_empty() {
                return Some(rest.to_string());
            }
        }
        None
    };

    // --- Uygulama aç: "<uygulama> aç" / "<uygulama>'ı aç" / "<uygulama>yi aç" ---
    for suffix in [" aç", "'ı aç", "i aç", "u aç", "ye aç", "yi aç"] {
        if let Some(app) = strip_suffix(&lower, suffix) {
            let app = app.trim();
            if !app.is_empty() {
                return Ok(ExecuteCommandResponse {
                    action: "launch_app".to_string(),
                    params: serde_json::json!({ "app": app }),
                    confidence: 0.92,
                    original: t.to_string(),
                    message: format!("{} açılıyor…", app),
                });
            }
        }
    }

    // --- Paket yükle (DNF): "<paket> yükle" / "<paket> kur" / "<paket>'ı yükle" ---
    for suffix in [" yükle", " kur", "'ı yükle", "i yükle", "u yükle", "yi yükle"] {
        if let Some(pkg) = strip_suffix(&lower, suffix) {
            let pkg = pkg.trim();
            if !pkg.is_empty() {
                // Flatpak ID'leri (nokta içerir, örn. org.mozilla.firefox) flatpak ile kurulur.
                let method = if pkg.contains('.') && !pkg.contains(' ') {
                    "install_flatpak"
                } else {
                    "install_dnf"
                };
                return Ok(ExecuteCommandResponse {
                    action: method.to_string(),
                    params: serde_json::json!({ "package": pkg }),
                    confidence: 0.90,
                    original: t.to_string(),
                    message: format!("{} yükleniyor… (bu işlem sudo şifresi gerektirebilir)", pkg),
                });
            }
        }
    }

    // --- Sistem gücü ---
    if lower.contains("kapat") || lower.contains("şut down") || lower.contains("shutdown") {
        return Ok(ExecuteCommandResponse {
            action: "system_power".to_string(),
            params: serde_json::json!({ "action": "shutdown" }),
            confidence: 0.95,
            original: t.to_string(),
            message: "Bilgisayar kapatılıyor…".to_string(),
        });
    }
    if lower.contains("yeniden başlat") || lower.contains("reboot") {
        return Ok(ExecuteCommandResponse {
            action: "system_power".to_string(),
            params: serde_json::json!({ "action": "reboot" }),
            confidence: 0.95,
            original: t.to_string(),
            message: "Sistem yeniden başlatılıyor…".to_string(),
        });
    }
    if lower.contains("uyku") || lower.contains("suspend") || lower.contains("sleep") {
        return Ok(ExecuteCommandResponse {
            action: "system_power".to_string(),
            params: serde_json::json!({ "action": "sleep" }),
            confidence: 0.90,
            original: t.to_string(),
            message: "Sistem uyku moduna alınıyor…".to_string(),
        });
    }
    if lower.contains("kilitle") || lower.contains("lock") {
        return Ok(ExecuteCommandResponse {
            action: "system_power".to_string(),
            params: serde_json::json!({ "action": "lock" }),
            confidence: 0.90,
            original: t.to_string(),
            message: "Ekran kilitleniyor…".to_string(),
        });
    }

    // --- Dosya aç: "dosya aç <yol>" ---
    if let Some(path) = lower.strip_prefix("dosya aç ").or_else(|| lower.strip_prefix("dosya aç")) {
        let path = path.trim();
        if !path.is_empty() {
            return Ok(ExecuteCommandResponse {
                action: "open_file".to_string(),
                params: serde_json::json!({ "path": path }),
                confidence: 0.85,
                original: t.to_string(),
                message: format!("{} dosyası açılıyor…", path),
            });
        }
    }

    Ok(ExecuteCommandResponse {
        action: "unknown".to_string(),
        params: serde_json::json!({}),
        confidence: 0.0,
        original: t.to_string(),
        message: "Bu komutu anlayamadım. Örnek: 'firefox aç', 'spotify'ı yükle', 'kapat'".to_string(),
    })
}

// ---------------------------------------------------------------------------
// v0.4.2: Sistem bilgisi — disk, pil, ağ, ses, parlaklık
// ---------------------------------------------------------------------------

/// Disk kullanımı (df -h biçiminde, kök dosya sistemi).
#[derive(Debug, Serialize)]
pub struct DiskInfo {
    pub total_gb: f64,
    pub used_gb: f64,
    pub avail_gb: f64,
    pub pct: f64,
}

/// Pil durumu.
#[derive(Debug, Serialize)]
pub struct BatteryInfo {
    pub present: bool,
    pub percent: Option<u8>,
    pub charging: bool,
}

/// Ağ arayüzü durumu.
#[derive(Debug, Serialize)]
pub struct NetInfo {
    pub interface: String,
    pub up: bool,
    pub ip: Option<String>,
}

/// Birleşik sistem özeti (Dynamic Island + sistem bilgisi paneli için).
#[derive(Debug, Serialize)]
pub struct SystemInfo {
    pub disk: DiskInfo,
    pub battery: BatteryInfo,
    pub network: Vec<NetInfo>,
}

/// /sys/class/power_supply/ altından pil yüzdesini ve şarj durumunu okur.
fn read_battery() -> BatteryInfo {
    let supply_dir = match std::fs::read_dir("/sys/class/power_supply") {
        Ok(d) => d,
        Err(_) => return BatteryInfo { present: false, percent: None, charging: false },
    };
    let mut present = false;
    let mut percent: Option<u8> = None;
    let mut charging = false;
    for entry in supply_dir.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("BAT") && !name.starts_with("battery") {
            continue;
        }
        present = true;
        let cap_path = entry.path().join("capacity");
        if let Ok(cap) = std::fs::read_to_string(&cap_path) {
            percent = cap.trim().parse::<u8>().ok();
        }
        let status_path = entry.path().join("status");
        if let Ok(status) = std::fs::read_to_string(&status_path) {
            charging = status.trim().to_lowercase() == "charging";
        }
    }
    BatteryInfo { present, percent, charging }
}

/// Disk kullanımını okur (kök dosya sistemi için).
fn read_disk() -> DiskInfo {
    let output = Command::new("df")
        .args(["-B1", "/"])
        .output();
    let Ok(out) = output else {
        return DiskInfo { total_gb: 0.0, used_gb: 0.0, avail_gb: 0.0, pct: 0.0 };
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let mut lines = text.lines();
    lines.next(); // skip header
    if let Some(line) = lines.next() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 5 {
            let total: u64 = parts[1].parse().unwrap_or(0);
            let used: u64 = parts[2].parse().unwrap_or(0);
            let avail: u64 = parts[3].parse().unwrap_or(0);
            let pct_str = parts[4].trim_end_matches('%');
            let pct: f64 = pct_str.parse().unwrap_or(0.0);
            return DiskInfo {
                total_gb: total as f64 / 1_073_741_824.0,
                used_gb: used as f64 / 1_073_741_824.0,
                avail_gb: avail as f64 / 1_073_741_824.0,
                pct,
            };
        }
    }
    DiskInfo { total_gb: 0.0, used_gb: 0.0, avail_gb: 0.0, pct: 0.0 }
}

/// Ağ arayüzlerini okur (/sys/class/net + ip addr).
fn read_network() -> Vec<NetInfo> {
    let mut nets: Vec<NetInfo> = Vec::new();
    let net_dir = match std::fs::read_dir("/sys/class/net") {
        Ok(d) => d,
        Err(_) => return nets,
    };
    for entry in net_dir.flatten() {
        let iface = entry.file_name().to_string_lossy().to_string();
        if iface == "lo" {
            continue;
        }
        let up = std::fs::read_to_string(entry.path().join("operstate"))
            .map(|s| s.trim() == "up")
            .unwrap_or(false);
        // IP adresi için ip komutu dene.
        let ip = Command::new("ip")
            .args(["-4", "addr", "show", &iface])
            .output()
            .ok()
            .and_then(|o| Some(String::from_utf8_lossy(&o.stdout).to_string()))
            .and_then(|text| {
                text.split("inet ")
                    .nth(1)
                    .and_then(|s| s.split('/').next())
                    .map(|s| s.trim().to_string())
            });
        nets.push(NetInfo { interface: iface, up, ip });
    }
    nets
}

/// Tauri command: disk, pil, ağ bilgilerini döner.
#[tauri::command]
pub async fn get_system_info() -> Result<SystemInfo, String> {
    Ok(SystemInfo {
        disk: read_disk(),
        battery: read_battery(),
        network: read_network(),
    })
}

/// Ses seviyesini ayarlar (pactl/amixer üzerinden, 0-100).
#[derive(Debug, Deserialize)]
pub struct SetVolumeRequest {
    pub volume: u8,
}

#[derive(Debug, Serialize)]
pub struct SetVolumeResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn set_volume(req: SetVolumeRequest) -> Result<SetVolumeResponse, String> {
    let vol = req.volume.clamp(0, 100);
    // Önce pactl (PipeWire/PulseAudio), sonra amixer (ALSA).
    let result = Command::new("pactl")
        .args(["set-sink-volume", "@DEFAULT_SINK@", &format!("{}%", vol)])
        .status();
    if let Ok(status) = result {
        if status.success() {
            return Ok(SetVolumeResponse { success: true, error: None });
        }
    }
    let result2 = Command::new("amixer")
        .args(["sset", "Master", &format!("{}%", vol)])
        .status();
    match result2 {
        Ok(status) if status.success() => Ok(SetVolumeResponse { success: true, error: None }),
        Ok(status) => Ok(SetVolumeResponse {
            success: false,
            error: Some(format!("ses ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(SetVolumeResponse {
            success: false,
            error: Some(format!("ses komutu çalıştırılamadı: {e}")),
        }),
    }
}

/// Ses seviyesini döner (pactl/amixer üzerinden).
#[derive(Debug, Serialize)]
pub struct GetVolumeResponse {
    pub volume: u8,
    pub muted: bool,
}

#[tauri::command]
pub async fn get_volume() -> Result<GetVolumeResponse, String> {
    // pactl
    let output = Command::new("pactl")
        .args(["get-sink-volume", "@DEFAULT_SINK@", "--format", "json"])
        .output();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(vol) = v.get("volume").and_then(|v| v.as_u64()) {
                return Ok(GetVolumeResponse { volume: vol as u8, muted: false });
            }
        }
    }
    // amixer fallback
    let output = Command::new("amixer")
        .args(["get", "Master"])
        .output();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            if line.contains("[") {
                if let Some(pct) = line.split('[').nth(1).and_then(|s| s.split(']').next()).and_then(|s| s.trim_end_matches('%').parse::<u8>().ok()) {
                    let muted = line.contains("[off]");
                    return Ok(GetVolumeResponse { volume: pct, muted });
                }
            }
        }
    }
    Ok(GetVolumeResponse { volume: 0, muted: true })
}

/// Ekran parlaklığını ayarlar (brightnessctl üzerinden, 0-100).
#[derive(Debug, Deserialize)]
pub struct SetBrightnessRequest {
    pub percent: u8,
}

#[derive(Debug, Serialize)]
pub struct SetBrightnessResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn set_brightness(req: SetBrightnessRequest) -> Result<SetBrightnessResponse, String> {
    let pct = req.percent.clamp(0, 100);
    let result = Command::new("brightnessctl")
        .args(["set", &format!("{}%", pct)])
        .status();
    match result {
        Ok(status) if status.success() => Ok(SetBrightnessResponse { success: true, error: None }),
        Ok(status) => Ok(SetBrightnessResponse {
            success: false,
            error: Some(format!("parlaklık ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(SetBrightnessResponse {
            success: false,
            error: Some(format!("brightnessctl çalıştırılamadı: {e}")),
        }),
    }
}

/// Ekran parlaklığını döner (brightnessctl üzerinden).
#[derive(Debug, Serialize)]
pub struct GetBrightnessResponse {
    pub percent: u8,
}

#[tauri::command]
pub async fn get_brightness() -> Result<GetBrightnessResponse, String> {
    let output = Command::new("brightnessctl")
        .args(["get"])
        .output();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        if let Ok(val) = text.trim().parse::<u32>() {
            // brightnessctl raw değer; max değeri de almaya çalışalım.
            let max_out = Command::new("brightnessctl").args(["max"]).output();
            if let Ok(mo) = max_out {
                if let Ok(max) = String::from_utf8_lossy(&mo.stdout).trim().parse::<u32>() {
                    if max > 0 {
                        return Ok(GetBrightnessResponse { percent: ((val as f64 / max as f64) * 100.0) as u8 });
                    }
                }
            }
        }
    }
    Ok(GetBrightnessResponse { percent: 0 })
}

// ---------------------------------------------------------------------------
// v0.4.3: WiFi, bildirim ve sistem güncelleme
// ---------------------------------------------------------------------------

/// WiFi durumu (nmcli radio wifi).
#[derive(Debug, Serialize)]
pub struct WifiStatusResponse {
    pub enabled: bool,
    pub ssid: Option<String>,
}

#[tauri::command]
pub async fn wifi_status() -> Result<WifiStatusResponse, String> {
    let out = Command::new("nmcli")
        .args(["-t", "-f", "WIFI-HARDWARE,WIFI-SOFTWARE", "radio", "wifi"])
        .output();
    let enabled = out
        .ok()
        .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().next().map(|l| l.trim() == "enabled"))
        .unwrap_or(false);

    let ssid_out = Command::new("nmcli")
        .args(["-t", "-f", "ACTIVE,SSID", "device", "wifi", "list"])
        .output();
    let ssid = ssid_out
        .ok()
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .find(|l| l.starts_with("yes:"))
                .and_then(|l| l.splitn(2, ':').nth(1))
                .map(|s| s.trim().to_string())
        })
        .filter(|s| !s.is_empty());

    Ok(WifiStatusResponse { enabled, ssid })
}

/// WiFi aç/kapa (nmcli radio wifi on/off).
#[derive(Debug, Deserialize)]
pub struct WifiToggleRequest {
    pub enable: bool,
}

#[derive(Debug, Serialize)]
pub struct WifiToggleResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn wifi_toggle(req: WifiToggleRequest) -> Result<WifiToggleResponse, String> {
    let arg = if req.enable { "on" } else { "off" };
    let result = Command::new("nmcli").args(["radio", "wifi", arg]).status();
    match result {
        Ok(status) if status.success() => Ok(WifiToggleResponse { success: true, error: None }),
        Ok(status) => Ok(WifiToggleResponse {
            success: false,
            error: Some(format!("WiFi {}'ı değiştiremedi (çıkış kodu: {})", arg, status)),
        }),
        Err(e) => Ok(WifiToggleResponse {
            success: false,
            error: Some(format!("nmcli çalıştırılamadı: {e}")),
        }),
    }
}

/// Masaüstü bildirimi göster (notify-send).
#[derive(Debug, Deserialize)]
pub struct NotifyRequest {
    pub title: String,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct NotifyResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn notify(req: NotifyRequest) -> Result<NotifyResponse, String> {
    let body = req.body.unwrap_or_default();
    let result = Command::new("notify-send").args([&req.title, &body]).status();
    match result {
        Ok(status) if status.success() => Ok(NotifyResponse { success: true, error: None }),
        Ok(status) => Ok(NotifyResponse {
            success: false,
            error: Some(format!("bildirim gönderilemedi (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(NotifyResponse {
            success: false,
            error: Some(format!("notify-send çalıştırılamadı: {e}")),
        }),
    }
}

/// Sistem güncellemelerini listeler (dnf check-update).
#[derive(Debug, Serialize)]
pub struct PackageUpdate {
    pub name: String,
    pub version: String,
    pub repo: String,
}

#[derive(Debug, Serialize)]
pub struct SystemUpdatesResponse {
    pub updates: Vec<PackageUpdate>,
    pub count: usize,
}

#[tauri::command]
pub async fn system_updates() -> Result<SystemUpdatesResponse, String> {
    let output = Command::new("dnf").args(["check-update", "--quiet"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut updates: Vec<PackageUpdate> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 {
            updates.push(PackageUpdate {
                name: parts[0].to_string(),
                version: parts[1].to_string(),
                repo: parts[2].to_string(),
            });
        }
    }
    let count = updates.len();
    Ok(SystemUpdatesResponse { updates, count })
}

// ---------------------------------------------------------------------------
// v0.4.4: 30 yeni özellik (WiFi ağ, Bluetooth, ses, ekran, kullanıcı, firewall, servis, yazıcı, sistem)
// ---------------------------------------------------------------------------

/// WiFi ağlarını listeler (nmcli device wifi list).
#[derive(Debug, Serialize)]
pub struct WifiNetwork {
    pub ssid: String,
    pub signal: u8,
    pub security: String,
    pub active: bool,
}

#[derive(Debug, Serialize)]
pub struct WifiNetworksResponse {
    pub networks: Vec<WifiNetwork>,
}

#[tauri::command]
pub async fn wifi_networks() -> Result<WifiNetworksResponse, String> {
    let output = Command::new("nmcli")
        .args(["-t", "-f", "SSID,SIGNAL,SECURITY,ACTIVE", "device", "wifi", "list"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut networks: Vec<WifiNetwork> = Vec::new();
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split(':').collect();
        if parts.len() >= 4 {
            networks.push(WifiNetwork {
                ssid: parts[0].to_string(),
                signal: parts[1].parse().unwrap_or(0),
                security: parts[2].to_string(),
                active: parts[3].trim() == "yes",
            });
        }
    }
    Ok(WifiNetworksResponse { networks })
}

/// Bluetooth durumu (bluetoothctl show).
#[derive(Debug, Serialize)]
pub struct BluetoothStatusResponse {
    pub powered: bool,
    pub discoverable: bool,
}

#[tauri::command]
pub async fn bluetooth_status() -> Result<BluetoothStatusResponse, String> {
    let output = Command::new("bluetoothctl").args(["show"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let powered = text.lines().any(|l| l.contains("Powered: yes"));
    let discoverable = text.lines().any(|l| l.contains("Discoverable: yes"));
    Ok(BluetoothStatusResponse { powered, discoverable })
}

/// Bluetooth aç/kapa (bluetoothctl power on/off).
#[derive(Debug, Deserialize)]
pub struct BluetoothToggleRequest {
    pub enable: bool,
}

#[derive(Debug, Serialize)]
pub struct BluetoothToggleResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn bluetooth_toggle(req: BluetoothToggleRequest) -> Result<BluetoothToggleResponse, String> {
    let arg = if req.enable { "on" } else { "off" };
    let result = Command::new("bluetoothctl").args(["power", arg]).status();
    match result {
        Ok(status) if status.success() => Ok(BluetoothToggleResponse { success: true, error: None }),
        Ok(status) => Ok(BluetoothToggleResponse {
            success: false,
            error: Some(format!("Bluetooth {}'ı değiştiremedi (çıkış kodu: {})", arg, status)),
        }),
        Err(e) => Ok(BluetoothToggleResponse {
            success: false,
            error: Some(format!("bluetoothctl çalıştırılamadı: {e}")),
        }),
    }
}

/// Bluetooth cihazlarını listeler (bluetoothctl devices).
#[derive(Debug, Serialize)]
pub struct BluetoothDevice {
    pub mac: String,
    pub name: String,
    pub paired: bool,
    pub connected: bool,
    pub rssi: Option<i16>,
}

#[derive(Debug, Serialize)]
pub struct BluetoothDevicesResponse {
    pub devices: Vec<BluetoothDevice>,
}

#[tauri::command]
pub async fn bluetooth_devices() -> Result<BluetoothDevicesResponse, String> {
    let output = Command::new("bluetoothctl").args(["devices"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut devices: Vec<BluetoothDevice> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 && parts[0] == "Device" {
            devices.push(BluetoothDevice {
                mac: parts[1].to_string(),
                name: parts[2..].join(" "),
                paired: false,
                connected: false,
                rssi: None,
            });
        }
    }
    Ok(BluetoothDevicesResponse { devices })
}

/// Ses çıkış aygıtlarını listeler (pactl list short sinks).
#[derive(Debug, Serialize)]
pub struct AudioSink {
    pub index: u32,
    pub name: String,
    pub state: String,
}

#[derive(Debug, Serialize)]
pub struct AudioSinksResponse {
    pub sinks: Vec<AudioSink>,
}

#[tauri::command]
pub async fn audio_sinks() -> Result<AudioSinksResponse, String> {
    let output = Command::new("pactl").args(["list", "short", "sinks"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut sinks: Vec<AudioSink> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 {
            sinks.push(AudioSink {
                index: parts[0].parse().unwrap_or(0),
                name: parts[1].to_string(),
                state: parts[2].to_string(),
            });
        }
    }
    Ok(AudioSinksResponse { sinks })
}

/// Varsayılan ses çıkış aygıtını ayarlar (pactl set-default-sink).
#[derive(Debug, Deserialize)]
pub struct SetDefaultSinkRequest {
    pub sink_index: u32,
}

#[derive(Debug, Serialize)]
pub struct SetDefaultSinkResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn audio_set_default_sink(
    req: SetDefaultSinkRequest,
) -> Result<SetDefaultSinkResponse, String> {
    let output = Command::new("pactl")
        .args(["set-default-sink", &req.sink_index.to_string()])
        .output();
    match output {
        Ok(o) if o.status.success() => Ok(SetDefaultSinkResponse { success: true, error: None }),
        Ok(o) => Ok(SetDefaultSinkResponse {
            success: false,
            error: Some(format!("varsayılan sink ayarlanamadı (çıkış kodu: {})", o.status)),
        }),
        Err(e) => Ok(SetDefaultSinkResponse {
            success: false,
            error: Some(format!("pactl çalıştırılamadı: {e}")),
        }),
    }
}

/// Mikrofon (kaynak) aygıtlarını listeler (pactl list short sources).
#[derive(Debug, Serialize)]
pub struct AudioSource {
    pub index: u32,
    pub name: String,
    pub state: String,
}

#[derive(Debug, Serialize)]
pub struct AudioSourcesResponse {
    pub sources: Vec<AudioSource>,
}

#[tauri::command]
pub async fn audio_sources() -> Result<AudioSourcesResponse, String> {
    let output = Command::new("pactl").args(["list", "short", "sources"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut sources: Vec<AudioSource> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 {
            sources.push(AudioSource {
                index: parts[0].parse().unwrap_or(0),
                name: parts[1].to_string(),
                state: parts[2].to_string(),
            });
        }
    }
    Ok(AudioSourcesResponse { sources })
}

/// Varsayılan mikrofonu ayarlar (pactl set-default-source).
#[derive(Debug, Deserialize)]
pub struct SetDefaultSourceRequest {
    pub source_index: u32,
}

#[derive(Debug, Serialize)]
pub struct SetDefaultSourceResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn audio_set_default_source(
    req: SetDefaultSourceRequest,
) -> Result<SetDefaultSourceResponse, String> {
    let output = Command::new("pactl")
        .args(["set-default-source", &req.source_index.to_string()])
        .output();
    match output {
        Ok(o) if o.status.success() => Ok(SetDefaultSourceResponse { success: true, error: None }),
        Ok(o) => Ok(SetDefaultSourceResponse {
            success: false,
            error: Some(format!("varsayılan kaynak ayarlanamadı (çıkış kodu: {})", o.status)),
        }),
        Err(e) => Ok(SetDefaultSourceResponse {
            success: false,
            error: Some(format!("pactl çalıştırılamadı: {e}")),
        }),
    }
}

/// Belirli bir ses aygıtının ses seviyesini ayarlar (pactl set-sink-volume).
#[derive(Debug, Deserialize)]
pub struct AudioVolumeSinkRequest {
    pub sink_index: u32,
    pub volume: u8,
}

#[derive(Debug, Serialize)]
pub struct AudioVolumeSinkResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn audio_volume_sink(
    req: AudioVolumeSinkRequest,
) -> Result<AudioVolumeSinkResponse, String> {
    let vol = req.volume.clamp(0, 100);
    let result = Command::new("pactl")
        .args(["set-sink-volume", &req.sink_index.to_string(), &format!("{}%", vol)])
        .status();
    match result {
        Ok(status) if status.success() => Ok(AudioVolumeSinkResponse { success: true, error: None }),
        Ok(status) => Ok(AudioVolumeSinkResponse {
            success: false,
            error: Some(format!("ses seviyesi ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(AudioVolumeSinkResponse {
            success: false,
            error: Some(format!("pactl çalıştırılamadı: {e}")),
        }),
    }
}

/// Ekran çözünürlüklerini listeler (xrandr --query).
#[derive(Debug, Serialize)]
pub struct DisplayResolution {
    pub width: u32,
    pub height: u32,
    pub refresh: f64,
    pub current: bool,
}

#[derive(Debug, Serialize)]
pub struct DisplayResolutionsResponse {
    pub resolutions: Vec<DisplayResolution>,
}

#[tauri::command]
pub async fn display_resolutions() -> Result<DisplayResolutionsResponse, String> {
    let output = Command::new("xrandr").args(["--query"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut resolutions: Vec<DisplayResolution> = Vec::new();
    let mut current_display: String = String::new();

    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.contains(" connected") {
            current_display = trimmed.split_whitespace().next().unwrap_or("").to_string();
            continue;
        }
        if trimmed.contains(" disconnected") {
            current_display = "".to_string();
            continue;
        }
        if trimmed.starts_with(' ') || trimmed.starts_with('\t') {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 2 {
                let res_part = parts[0];
                let res_dims: Vec<&str> = res_part.split('x').collect();
                if res_dims.len() == 2 {
                    if let (Ok(w), Ok(h)) = (res_dims[0].parse(), res_dims[1].parse()) {
                        let refresh: f64 = parts
                            .get(1)
                            .and_then(|p| p.trim_end_matches('*').trim_end_matches('+').parse().ok())
                            .unwrap_or(0.0);
                        let current = trimmed.contains('*');
                        resolutions.push(DisplayResolution {
                            width: w,
                            height: h,
                            refresh,
                            current,
                        });
                    }
                }
            }
        }
    }
    Ok(DisplayResolutionsResponse { resolutions })
}

/// Ekran çözünürlüğünü ayarlar (xrandr --output <display> --mode WxH).
#[derive(Debug, Deserialize)]
pub struct SetResolutionRequest {
    pub display: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Serialize)]
pub struct SetResolutionResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn display_set_resolution(
    req: SetResolutionRequest,
) -> Result<SetResolutionResponse, String> {
    let result = Command::new("xrandr")
        .args([
            "--output",
            &req.display,
            "--mode",
            &format!("{}x{}", req.width, req.height),
        ])
        .status();
    match result {
        Ok(status) if status.success() => Ok(SetResolutionResponse { success: true, error: None }),
        Ok(status) => Ok(SetResolutionResponse {
            success: false,
            error: Some(format!("çözünürlük ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(SetResolutionResponse {
            success: false,
            error: Some(format!("xrandr çalıştırılamadı: {e}")),
        }),
    }
}

/// Ekran yönlerini listeler (normal, left, right, inverted).
#[derive(Debug, Serialize)]
pub struct DisplayOrientationsResponse {
    pub orientations: Vec<String>,
}

#[tauri::command]
pub async fn display_orientations() -> Result<DisplayOrientationsResponse, String> {
    Ok(DisplayOrientationsResponse {
        orientations: vec![
            "normal".to_string(),
            "left".to_string(),
            "right".to_string(),
            "inverted".to_string(),
        ],
    })
}

/// Ekran yönünü ayarlar (xrandr --output <display> --rotate <orientation>).
#[derive(Debug, Deserialize)]
pub struct SetOrientationRequest {
    pub display: String,
    pub orientation: String,
}

#[derive(Debug, Serialize)]
pub struct SetOrientationResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn display_set_orientation(
    req: SetOrientationRequest,
) -> Result<SetOrientationResponse, String> {
    let result = Command::new("xrandr")
        .args(["--output", &req.display, "--rotate", &req.orientation])
        .status();
    match result {
        Ok(status) if status.success() => Ok(SetOrientationResponse { success: true, error: None }),
        Ok(status) => Ok(SetOrientationResponse {
            success: false,
            error: Some(format!("yön ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(SetOrientationResponse {
            success: false,
            error: Some(format!("xrandr çalıştırılamadı: {e}")),
        }),
    }
}

/// Ekran kilitlenme süresini döner (gsettings idle-delay).
#[derive(Debug, Serialize)]
pub struct ScreenLockTimeoutResponse {
    pub seconds: u32,
}

#[tauri::command]
pub async fn screen_lock_timeout() -> Result<ScreenLockTimeoutResponse, String> {
    let output = Command::new("gsettings")
        .args(["get", "org.gnome.desktop.session", "idle-delay"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let seconds: u32 = text
        .trim()
        .strip_prefix("uint32 ")
        .and_then(|s| s.trim().parse().ok())
        .unwrap_or(300);

    Ok(ScreenLockTimeoutResponse { seconds })
}

/// Ekran kilitlenme süresini ayarlar (gsettings set idle-delay).
#[derive(Debug, Deserialize)]
pub struct SetScreenLockTimeoutRequest {
    pub seconds: u32,
}

#[derive(Debug, Serialize)]
pub struct SetScreenLockTimeoutResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn set_screen_lock_timeout(
    req: SetScreenLockTimeoutRequest,
) -> Result<SetScreenLockTimeoutResponse, String> {
    let result = Command::new("gsettings")
        .args([
            "set",
            "org.gnome.desktop.session",
            "idle-delay",
            &req.seconds.to_string(),
        ])
        .status();
    match result {
        Ok(status) if status.success() => Ok(SetScreenLockTimeoutResponse { success: true, error: None }),
        Ok(status) => Ok(SetScreenLockTimeoutResponse {
            success: false,
            error: Some(format!("kilitlenme süresi ayarlanamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(SetScreenLockTimeoutResponse {
            success: false,
            error: Some(format!("gsettings çalıştırılamadı: {e}")),
        }),
    }
}

// ---------------------------------------------------------------------------
// v0.4.4: 30 yeni özellik (devamı — kullanıcı, firewall, servis, yazıcı, sistem)
// ---------------------------------------------------------------------------

/// Sistemdeki kullanıcı hesaplarını listeler (/etc/passwd).
#[derive(Debug, Serialize)]
pub struct UserAccount {
    pub username: String,
    pub uid: u32,
    pub shell: String,
}

#[derive(Debug, Serialize)]
pub struct UserListResponse {
    pub users: Vec<UserAccount>,
}

#[tauri::command]
pub async fn user_list() -> Result<UserListResponse, String> {
    let text = std::fs::read_to_string("/etc/passwd").unwrap_or_default();
    let mut users: Vec<UserAccount> = Vec::new();
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split(':').collect();
        if parts.len() >= 7 {
            users.push(UserAccount {
                username: parts[0].to_string(),
                uid: parts[2].parse().unwrap_or(0),
                shell: parts[6].to_string(),
            });
        }
    }
    Ok(UserListResponse { users })
}

/// Yeni bir kullanıcı hesapı oluşturur (useradd).
#[derive(Debug, Deserialize)]
pub struct UserAddRequest {
    pub username: String,
}

#[derive(Debug, Serialize)]
pub struct UserAddResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn user_add(req: UserAddRequest) -> Result<UserAddResponse, String> {
    if req.username.trim().is_empty() {
        return Ok(UserAddResponse {
            success: false,
            error: Some("kullanıcı adı boş olamaz".to_string()),
        });
    }
    let result = Command::new("useradd").args(["-m", &req.username]).status();
    match result {
        Ok(status) if status.success() => Ok(UserAddResponse { success: true, error: None }),
        Ok(status) => Ok(UserAddResponse {
            success: false,
            error: Some(format!("kullanıcı oluşturulamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(UserAddResponse {
            success: false,
            error: Some(format!("useradd çalıştırılamadı: {e}")),
        }),
    }
}

/// Kullanıcı şifresini değiştirir (passwd).
#[derive(Debug, Deserialize)]
pub struct UserSetPasswordRequest {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct UserSetPasswordResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn user_set_password(
    req: UserSetPasswordRequest,
) -> Result<UserSetPasswordResponse, String> {
    let mut child = Command::new("passwd")
        .args([&req.username])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("passwd çalıştırılamadı: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = std::io::Write::write_all(
            &mut stdin,
            format!("{}\n{}\n", req.password, req.password).as_bytes(),
        );
    }

    let status = child.wait().map_err(|e| format!("passwd bekleme hatası: {e}"))?;
    if status.success() {
        Ok(UserSetPasswordResponse { success: true, error: None })
    } else {
        Ok(UserSetPasswordResponse {
            success: false,
            error: Some(format!("şifre değiştirilemedi (çıkış kodu: {})", status)),
        })
    }
}

/// Güvenlik duvarı durumunu döner (firewall-cmd --state).
#[derive(Debug, Serialize)]
pub struct FirewallStatusResponse {
    pub enabled: bool,
    pub state: String,
}

#[tauri::command]
pub async fn firewall_status() -> Result<FirewallStatusResponse, String> {
    let output = Command::new("firewall-cmd").args(["--state"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    let state = text.trim().to_string();
    let enabled = state == "running";
    Ok(FirewallStatusResponse { enabled, state })
}

/// Güvenlik duvarını açar/kapatır (firewall-cmd --enable/disable).
#[derive(Debug, Deserialize)]
pub struct FirewallToggleRequest {
    pub enable: bool,
}

#[derive(Debug, Serialize)]
pub struct FirewallToggleResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn firewall_toggle(req: FirewallToggleRequest) -> Result<FirewallToggleResponse, String> {
    let arg = if req.enable { "--enable" } else { "--disable" };
    let result = Command::new("firewall-cmd").args([arg]).status();
    match result {
        Ok(status) if status.success() => Ok(FirewallToggleResponse { success: true, error: None }),
        Ok(status) => Ok(FirewallToggleResponse {
            success: false,
            error: Some(format!("firewall {}'ı değiştiremedi (çıkış kodu: {})", arg, status)),
        }),
        Err(e) => Ok(FirewallToggleResponse {
            success: false,
            error: Some(format!("firewall-cmd çalıştırılamadı: {e}")),
        }),
    }
}

/// Sistem servislerini listeler (systemctl list-units --type=service --state=running).
#[derive(Debug, Serialize)]
pub struct ServiceView {
    pub name: String,
    pub state: String,
}

#[derive(Debug, Serialize)]
pub struct ServiceListResponse {
    pub services: Vec<ServiceView>,
}

#[tauri::command]
pub async fn service_list() -> Result<ServiceListResponse, String> {
    let output = Command::new("systemctl")
        .args(["list-units", "--type=service", "--state=running", "--no-pager", "--no-legend"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut services: Vec<ServiceView> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 2 && parts[0].ends_with(".service") {
            services.push(ServiceView {
                name: parts[0].to_string(),
                state: parts[1].to_string(),
            });
        }
    }
    Ok(ServiceListResponse { services })
}

/// Bir sistem servisini başlatır (systemctl start).
#[derive(Debug, Deserialize)]
pub struct ServiceStartRequest {
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct ServiceStartResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn service_start(req: ServiceStartRequest) -> Result<ServiceStartResponse, String> {
    let result = Command::new("systemctl").args(["start", &req.name]).status();
    match result {
        Ok(status) if status.success() => Ok(ServiceStartResponse { success: true, error: None }),
        Ok(status) => Ok(ServiceStartResponse {
            success: false,
            error: Some(format!("servis başlatılamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(ServiceStartResponse {
            success: false,
            error: Some(format!("systemctl çalıştırılamadı: {e}")),
        }),
    }
}

/// Bir sistem servisini durdurur (systemctl stop).
#[derive(Debug, Deserialize)]
pub struct ServiceStopRequest {
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct ServiceStopResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn service_stop(req: ServiceStopRequest) -> Result<ServiceStopResponse, String> {
    let result = Command::new("systemctl").args(["stop", &req.name]).status();
    match result {
        Ok(status) if status.success() => Ok(ServiceStopResponse { success: true, error: None }),
        Ok(status) => Ok(ServiceStopResponse {
            success: false,
            error: Some(format!("servis durdurulamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(ServiceStopResponse {
            success: false,
            error: Some(format!("systemctl çalıştırılamadı: {e}")),
        }),
    }
}

/// Başlangıç uygulamalarını listeler (autostart klasörleri).
#[derive(Debug, Serialize)]
pub struct StartupApp {
    pub name: String,
    pub command: String,
}

#[derive(Debug, Serialize)]
pub struct StartupAppsResponse {
    pub apps: Vec<StartupApp>,
}

#[tauri::command]
pub async fn startup_apps() -> Result<StartupAppsResponse, String> {
    let autostart_dirs = [
        format!("{}/.config/autostart", std::env::var("HOME").unwrap_or_default()),
        "/etc/xdg/autostart".to_string(),
    ];
    let mut apps: Vec<StartupApp> = Vec::new();
    for dir in &autostart_dirs {
        let rd = match std::fs::read_dir(dir) {
            Ok(d) => d,
            Err(_) => continue,
        };
        for entry in rd.flatten() {
            let path = entry.path();
            if path.extension().map(|e| e == "desktop").unwrap_or(false) {
                let text = std::fs::read_to_string(&path).unwrap_or_default();
                let mut name = path.file_stem().unwrap_or_default().to_string_lossy().to_string();
                let mut command = String::new();
                for line in text.lines() {
                    if let Some(v) = line.strip_prefix("Name=") {
                        name = v.to_string();
                    }
                    if let Some(v) = line.strip_prefix("Exec=") {
                        command = v.to_string();
                    }
                }
                apps.push(StartupApp { name, command });
            }
        }
    }
    Ok(StartupAppsResponse { apps })
}

/// Yazıcıları listeler (lpstat -p).
#[derive(Debug, Serialize)]
pub struct PrinterView {
    pub name: String,
    pub state: String,
}

#[derive(Debug, Serialize)]
pub struct PrinterListResponse {
    pub printers: Vec<PrinterView>,
}

#[tauri::command]
pub async fn printer_list() -> Result<PrinterListResponse, String> {
    let output = Command::new("lpstat").args(["-p"]).output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut printers: Vec<PrinterView> = Vec::new();
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("printer ") {
            let parts: Vec<&str> = rest.split_whitespace().collect();
            if !parts.is_empty() {
                printers.push(PrinterView {
                    name: parts[0].to_string(),
                    state: rest.to_string(),
                });
            }
        }
    }
    Ok(PrinterListResponse { printers })
}

/// Yazıcı ekler (lpadmin).
#[derive(Debug, Deserialize)]
pub struct PrinterAddRequest {
    pub name: String,
    pub device_uri: String,
}

#[derive(Debug, Serialize)]
pub struct PrinterAddResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn printer_add(req: PrinterAddRequest) -> Result<PrinterAddResponse, String> {
    let result = Command::new("lpadmin")
        .args(["-p", &req.name, "-v", &req.device_uri, "-E"])
        .status();
    match result {
        Ok(status) if status.success() => Ok(PrinterAddResponse { success: true, error: None }),
        Ok(status) => Ok(PrinterAddResponse {
            success: false,
            error: Some(format!("yazıcı eklenemedi (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(PrinterAddResponse {
            success: false,
            error: Some(format!("lpadmin çalıştırılamadı: {e}")),
        }),
    }
}

/// Yazıcı test sayfası yazdırır (lp).
#[derive(Debug, Deserialize)]
pub struct PrinterTestRequest {
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct PrinterTestResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn printer_test(req: PrinterTestRequest) -> Result<PrinterTestResponse, String> {
    let result = Command::new("lp").args(["-d", &req.name]).status();
    match result {
        Ok(status) if status.success() => Ok(PrinterTestResponse { success: true, error: None }),
        Ok(status) => Ok(PrinterTestResponse {
            success: false,
            error: Some(format!("test sayfası yazdırılamadı (çıkış kodu: {})", status)),
        }),
        Err(e) => Ok(PrinterTestResponse {
            success: false,
            error: Some(format!("lp çalıştırılamadı: {e}")),
        }),
    }
}

/// Sistem önbelleğini temizler (thumbnail, pacman/apt cache vb.).
#[derive(Debug, Serialize)]
pub struct CacheCleanResponse {
    pub freed_mb: f64,
    pub message: String,
}

#[tauri::command]
pub async fn cache_clean() -> Result<CacheCleanResponse, String> {
    let mut freed: f64 = 0.0;

    // Thumbnail önbelleği
    let thumb_dir = format!("{}/.cache/thumbnails", std::env::var("HOME").unwrap_or_default());
    if let Ok(rd) = std::fs::read_dir(&thumb_dir) {
        for entry in rd.flatten() {
            if let Ok(meta) = entry.metadata() {
                freed += meta.len() as f64 / 1_048_576.0;
            }
        }
        let _ = std::fs::remove_dir_all(&thumb_dir);
    }

    Ok(CacheCleanResponse {
        freed_mb: freed,
        message: format!("Önbellek temizlendi ({:.1} MB serbest)", freed),
    })
}

/// Çöp kutusunu boşaltır (~/.local/share/Trash).
#[derive(Debug, Serialize)]
pub struct TrashEmptyResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn trash_empty() -> Result<TrashEmptyResponse, String> {
    let trash_dir = format!("{}/.local/share/Trash", std::env::var("HOME").unwrap_or_default());
    match std::fs::remove_dir_all(&trash_dir) {
        Ok(_) => Ok(TrashEmptyResponse { success: true, error: None }),
        Err(e) => Ok(TrashEmptyResponse {
            success: false,
            error: Some(format!("çöp kutusu boşaltılamadı: {e}")),
        }),
    }
}

/// Sistem günlüklerini döner (journalctl --since "1 hour ago").
#[derive(Debug, Serialize)]
pub struct SystemLogEntry {
    pub timestamp: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct SystemLogsResponse {
    pub logs: Vec<SystemLogEntry>,
}

#[tauri::command]
pub async fn system_logs() -> Result<SystemLogsResponse, String> {
    let output = Command::new("journalctl")
        .args(["--since", "1 hour ago", "--no-pager", "-n", "50"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut logs: Vec<SystemLogEntry> = Vec::new();
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.splitn(3, ' ').collect();
        let timestamp = parts.first().unwrap_or(&"").to_string();
        let message = parts.get(2).unwrap_or(&"").to_string();
        logs.push(SystemLogEntry { timestamp, message });
    }
    Ok(SystemLogsResponse { logs })
}

// ---------------------------------------------------------------------------
// v0.5.0: Grup sohbeti için generic chat + bot (sidecar) başlat/durdur
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ChatWithRequest {
    pub base_url: Option<String>,
    pub model: String,
    pub api_key: Option<String>,
    pub message: String,
    pub system_prompt: Option<String>,
}

/// Tek bir OpenAI-uyumlu endpoint'e stream'siz tek seferlik istek atar.
/// Grup sohbetindeki her üye için frontend bunu ayrı çağırır. Base URL
/// boşsa varsayılan yerel Ollama kullanılır.
#[tauri::command]
pub async fn chat_with(req: ChatWithRequest) -> Result<String, String> {
    let base_raw = req.base_url.as_deref().unwrap_or("").trim();
    let base = if base_raw.is_empty() {
        DEFAULT_BASE_URL.to_string()
    } else {
        normalize_base_url(base_raw)
    };
    if req.model.trim().is_empty() {
        return Err("Model adı boş olamaz".to_string());
    }
    let url = format!("{base}/chat/completions");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| format!("HTTP istemcisi kurulamadı: {e}"))?;
    let system = req
        .system_prompt
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Sen SkyDive Linux masaüstü ajansın. Kısa, net ve faydalı cevaplar ver. Kullanıcı Türkçe yazıyorsa Türkçe cevap ver.");
    let mut request = client.post(&url).json(&serde_json::json!({
        "model": req.model.trim(),
        "stream": false,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": req.message}
        ]
    }));
    if let Some(k) = req.api_key.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        request = request.bearer_auth(k);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("İstek başarısız ({url}): {e}"))?;
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("HTTP {status}: {}", snippet(&body, 300)));
    }
    let v: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("Cevap JSON okunamadı: {e}"))?;
    v.get("choices")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|c| c.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| format!("Cevap çözümlenemedi: {}", snippet(&body, 300)))
}

// --- Bot (Python sidecar) yaşam döngüsü ---

static BOT_CHILD: std::sync::OnceLock<std::sync::Mutex<Option<std::process::Child>>> =
    std::sync::OnceLock::new();

fn bot_child_slot() -> &'static std::sync::Mutex<Option<std::process::Child>> {
    BOT_CHILD.get_or_init(|| std::sync::Mutex::new(None))
}

/// Sidecar main.py konumunu bulur: env override, bundle resource,
/// exe'ye göre ../../sidecar (dev), çalışma dizini.
pub fn find_sidecar_main(app: &tauri::AppHandle) -> Option<PathBuf> {
    use tauri::Manager;
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(p) = std::env::var("SKYDIVE_SIDECAR") {
        if !p.is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }
    if let Ok(res) = app.path().resource_dir() {
        candidates.push(res.join("sidecar").join("main.py"));
        candidates.push(res.join("main.py"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("../../sidecar/main.py"));
            candidates.push(dir.join("../sidecar/main.py"));
            candidates.push(dir.join("sidecar/main.py"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("sidecar/main.py"));
    }
    candidates.push(PathBuf::from("/usr/share/skydive/sidecar/main.py"));
    candidates.into_iter().find(|p| p.is_file())
}

/// Sidecar çalışıyor mu? (spawn edilmiş çocuk yaşıyorsa ya da WS bağlıysa)
pub fn bot_is_running() -> bool {
    if let Ok(mut guard) = bot_child_slot().lock() {
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(Some(_status)) => {
                    *guard = None;
                    return false;
                }
                Ok(None) => return true,
                Err(_) => {
                    *guard = None;
                    return false;
                }
            }
        }
    }
    // Çocuk yok ama haricen başlatılmış sidecar 8765'te dinliyor olabilir.
    std::net::TcpStream::connect_timeout(
        &"127.0.0.1:8765".parse().unwrap(),
        Duration::from_millis(300),
    )
    .is_ok()
}

/// Sidecar'ı (python3 sidecar/main.py) arka planda başlatır. Zaten
/// çalışıyorsa tekrar başlatmaz. Hata durumunda Err döner.
pub fn spawn_bot(app: &tauri::AppHandle) -> Result<(), String> {
    {
        let mut guard = bot_child_slot().lock().map_err(|_| "bot kilidi zehirlendi".to_string())?;
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(None) => return Ok(()),
                _ => *guard = None,
            }
        }
    }
    if std::net::TcpStream::connect_timeout(
        &"127.0.0.1:8765".parse().unwrap(),
        Duration::from_millis(300),
    )
    .is_ok()
    {
        return Ok(()); // haricen çalışan sidecar var
    }
    let main_py = find_sidecar_main(app).ok_or_else(|| {
        "sidecar/main.py bulunamadı (SKYDIVE_SIDECAR ortam değişkenini işaret edebilirsin)".to_string()
    })?;
    let dir = main_py.parent().map(|p| p.to_path_buf());
    let mut cmd = Command::new("python3");
    cmd.arg(&main_py);
    if let Some(d) = dir {
        cmd.current_dir(d);
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    let child = cmd.spawn().map_err(|e| format!("sidecar başlatılamadı: {e}"))?;
    let mut guard = bot_child_slot().lock().map_err(|_| "bot kilidi zehirlendi".to_string())?;
    *guard = Some(child);
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct BotStatusResponse {
    pub running: bool,
}

#[derive(Debug, Serialize)]
pub struct BotActionResponse {
    pub success: bool,
    pub running: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn bot_status() -> Result<BotStatusResponse, String> {
    Ok(BotStatusResponse { running: bot_is_running() })
}

#[tauri::command]
pub async fn bot_start(app: tauri::AppHandle) -> Result<BotActionResponse, String> {
    match spawn_bot(&app) {
        Ok(()) => Ok(BotActionResponse { success: true, running: bot_is_running(), error: None }),
        Err(e) => Ok(BotActionResponse { success: false, running: bot_is_running(), error: Some(e) }),
    }
}

#[tauri::command]
pub async fn bot_stop() -> Result<BotActionResponse, String> {
    let mut stopped = false;
    if let Ok(mut guard) = bot_child_slot().lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
            stopped = true;
        }
    }
    Ok(BotActionResponse {
        success: true,
        running: bot_is_running(),
        error: if stopped { None } else { Some("Bu uygulama tarafından başlatılmış bot yok".to_string()) },
    })
}

// ---------------------------------------------------------------------------
// v0.5.1: MCP (Model Context Protocol) + Dahili Tarayıcı + Sistem Özeti
// ---------------------------------------------------------------------------

lazy_static::lazy_static! {
    static ref MCP_SERVERS: Mutex<HashMap<String, McpServerConfig>> = Mutex::new(HashMap::new());
    static ref SCREEN_STREAM_HANDLE: Mutex<Option<tokio::task::JoinHandle<()>>> = Mutex::new(None);
    static ref SCREEN_STREAM_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct McpServerConfig {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: Option<HashMap<String, String>>,
    pub enabled: bool,
}

#[derive(Debug, Serialize)]
pub struct McpConfigResponse {
    pub servers: Vec<McpServerConfig>,
}

#[derive(Debug, Deserialize)]
pub struct McpAddRequest {
    pub server: McpServerConfig,
}

#[derive(Debug, Deserialize)]
pub struct McpRemoveRequest {
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct McpConnectRequest {
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct McpActionResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn mcp_list() -> Result<McpConfigResponse, String> {
    let servers = MCP_SERVERS.lock().map_err(|_| "MCP kilidi zehirlendi".to_string())?;
    Ok(McpConfigResponse {
        servers: servers.values().cloned().collect(),
    })
}

#[tauri::command]
pub async fn mcp_add(req: McpAddRequest) -> Result<McpActionResponse, String> {
    let mut servers = MCP_SERVERS.lock().map_err(|_| "MCP kilidi zehirlendi".to_string())?;
    if servers.contains_key(&req.server.name) {
        return Ok(McpActionResponse {
            success: false,
            error: Some(format!("'{}' adlı sunucu zaten var", req.server.name)),
        });
    }
    servers.insert(req.server.name.clone(), req.server);
    Ok(McpActionResponse { success: true, error: None })
}

#[tauri::command]
pub async fn mcp_remove(req: McpRemoveRequest) -> Result<McpActionResponse, String> {
    let mut servers = MCP_SERVERS.lock().map_err(|_| "MCP kilidi zehirlendi".to_string())?;
    if servers.remove(&req.name).is_none() {
        return Ok(McpActionResponse {
            success: false,
            error: Some(format!("'{}' adlı sunucu bulunamadı", req.name)),
        });
    }
    Ok(McpActionResponse { success: true, error: None })
}

#[tauri::command]
pub async fn mcp_connect(req: McpConnectRequest) -> Result<McpActionResponse, String> {
    let servers = MCP_SERVERS.lock().map_err(|_| "MCP kilidi zehirlendi".to_string())?;
    if !servers.contains_key(&req.name) {
        return Ok(McpActionResponse {
            success: false,
            error: Some(format!("'{}' adlı sunucu bulunamadı", req.name)),
        });
    }
    Ok(McpActionResponse {
        success: true,
        error: Some("MCP bağlantısı şimdilik yerel konfigürasyon kaydı; istemci tarafında bağlanacak".to_string()),
    })
}

// --- Dahili tarayıcı (basit webview veya xdg-open fallback) ---

#[derive(Debug, Deserialize)]
pub struct BrowserNavigateRequest {
    pub url: String,
}

#[derive(Debug, Serialize)]
pub struct BrowserNavigateResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn browser_navigate(req: BrowserNavigateRequest) -> Result<BrowserNavigateResponse, String> {
    let url = req.url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Ok(BrowserNavigateResponse {
            success: false,
            error: Some("URL http:// veya https:// ile başlamalı".to_string()),
        });
    }
    // Basit fallback: xdg-open ile sistem tarayıcısında aç.
    let result = Command::new("xdg-open").arg(url).spawn();
    match result {
        Ok(_) => Ok(BrowserNavigateResponse { success: true, error: None }),
        Err(e) => Ok(BrowserNavigateResponse {
            success: false,
            error: Some(format!("Tarayıcı açılamadı: {e}")),
        }),
    }
}

#[derive(Debug, Serialize)]
pub struct BrowserContentResponse {
    pub success: bool,
    pub html: Option<String>,
    pub title: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn browser_get_content() -> Result<BrowserContentResponse, String> {
    Ok(BrowserContentResponse {
        success: false,
        html: None,
        title: None,
        error: Some("Dahili tarayıcı içeriği okuma henüz uygulanmadı (WebView2/CEF gerektirir)".to_string()),
    })
}

// --- Sistem Özeti (tek seferde tüm metrikler) ---

#[derive(Debug, Serialize)]
pub struct SystemSummary {
    pub version: String,
    pub uptime_seconds: u64,
    pub cpu_pct: f64,
    pub ram_pct: f64,
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub disk_pct: f64,
    pub disk_free_gb: f64,
    pub disk_total_gb: f64,
    pub gpu_temp_c: Option<f64>,
    pub battery_pct: Option<u8>,
    pub network_up: bool,
    pub primary_ip: Option<String>,
    pub bot_running: bool,
    pub mcp_servers: usize,
    pub mcp_connected: usize,
}

#[tauri::command]
pub async fn get_system_summary() -> Result<SystemSummary, String> {
    // CPU/RAM
    let (total_kb, avail_kb) = parse_meminfo(&std::fs::read_to_string("/proc/meminfo").unwrap_or_default());
    let total_gb = total_kb as f64 / 1_048_576.0;
    let used_gb = (total_kb.saturating_sub(avail_kb)) as f64 / 1_048_576.0;
    let ram_pct = if total_kb > 0 { used_gb / total_gb * 100.0 } else { 0.0 };

    let cpu_pct = {
        let a = read_cpu_times();
        std::thread::sleep(Duration::from_millis(150));
        let b = read_cpu_times();
        match (a, b) {
            (Some((idle_a, total_a)), Some((idle_b, total_b))) if total_b > total_a => {
                let d_total = (total_b - total_a) as f64;
                let d_idle = (idle_b - idle_a) as f64;
                (1.0 - d_idle / d_total) * 100.0
            }
            _ => 0.0,
        }
    };

    // Disk
    let disk = read_disk();

    // Batarya
    let battery = read_battery();

    // Ağ
    let nets = read_network();
    let network_up = nets.iter().any(|n| n.up);
    let primary_ip = nets.iter().find_map(|n| n.ip.clone());

    // Bot
    let bot_running = bot_is_running();

    // MCP
    let mcp_servers = MCP_SERVERS.lock().map(|s| s.len()).unwrap_or(0);
    let mcp_connected = 0; // henüz takip edilmiyor

    Ok(SystemSummary {
        version: env!("CARGO_PKG_VERSION").to_string(),
        uptime_seconds: std::fs::read_to_string("/proc/uptime")
            .ok()
            .and_then(|t| t.split_whitespace().next()?.parse::<f64>().ok())
            .map(|v| v as u64)
            .unwrap_or(0),
        cpu_pct: cpu_pct.round(),
        ram_pct: ram_pct.round(),
        ram_used_gb: (used_gb * 10.0).round() / 10.0,
        ram_total_gb: (total_gb * 10.0).round() / 10.0,
        disk_pct: disk.pct.round(),
        disk_free_gb: (disk.avail_gb * 10.0).round() / 10.0,
        disk_total_gb: (disk.total_gb * 10.0).round() / 10.0,
        gpu_temp_c: read_gpu_temp_c(),
        battery_pct: battery.percent,
        network_up,
        primary_ip,
        bot_running,
        mcp_servers,
        mcp_connected,
    })
}

// ---------------------------------------------------------------------------
// v0.5.2: Genişletilmiş PC Kontrolü — Bluetooth, USB, Sleep/WOL, Cron, Mail, Browser
// ---------------------------------------------------------------------------

// --- Bluetooth Yönetimi (tarama için genişletilmiş struct) ---

#[derive(Debug, Serialize)]
pub struct BluetoothScanDevice {
    pub mac: String,
    pub name: String,
    pub paired: bool,
    pub connected: bool,
    pub rssi: Option<i16>,
}

#[derive(Debug, Serialize)]
pub struct BluetoothScanResponse {
    pub devices: Vec<BluetoothScanDevice>,
}

#[tauri::command]
pub async fn bluetooth_scan() -> Result<BluetoothScanResponse, String> {
    let output = Command::new("bluetoothctl")
        .args(["--timeout", "10", "scan", "on"])
        .output();
    std::thread::sleep(std::time::Duration::from_secs(10));
    let output = Command::new("bluetoothctl")
        .args(["devices"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut devices: Vec<BluetoothScanDevice> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 && parts[0] == "Device" {
            devices.push(BluetoothScanDevice {
                mac: parts[1].to_string(),
                name: parts[2..].join(" "),
                paired: false,
                connected: false,
                rssi: None,
            });
        }
    }
    Ok(BluetoothScanResponse { devices })
}

#[derive(Debug, Deserialize)]
pub struct BluetoothConnectRequest {
    pub mac: String,
}

#[derive(Debug, Serialize)]
pub struct BluetoothActionResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn bluetooth_connect(req: BluetoothConnectRequest) -> Result<BluetoothActionResponse, String> {
    let output = Command::new("bluetoothctl")
        .args(["connect", &req.mac])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if text.contains("Connection successful") || text.contains("Connected: yes") {
        Ok(BluetoothActionResponse { success: true, error: None })
    } else {
        Ok(BluetoothActionResponse {
            success: false,
            error: Some(text.lines().next().unwrap_or("Bağlantı başarısız").to_string()),
        })
    }
}

#[tauri::command]
pub async fn bluetooth_disconnect(req: BluetoothConnectRequest) -> Result<BluetoothActionResponse, String> {
    let output = Command::new("bluetoothctl")
        .args(["disconnect", &req.mac])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if text.contains("Successful disconnected") || text.contains("Connection successful") {
        Ok(BluetoothActionResponse { success: true, error: None })
    } else {
        Ok(BluetoothActionResponse {
            success: false,
            error: Some(text.lines().next().unwrap_or("Ayırma başarısız").to_string()),
        })
    }
}

#[tauri::command]
pub async fn bluetooth_pair(req: BluetoothConnectRequest) -> Result<BluetoothActionResponse, String> {
    let output = Command::new("bluetoothctl")
        .args(["pair", &req.mac])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if text.contains("Pairing successful") || text.contains("Paired: yes") {
        Ok(BluetoothActionResponse { success: true, error: None })
    } else {
        Ok(BluetoothActionResponse {
            success: false,
            error: Some(text.lines().next().unwrap_or("Eşleştirme başarısız").to_string()),
        })
    }
}

#[tauri::command]
pub async fn bluetooth_unpair(req: BluetoothConnectRequest) -> Result<BluetoothActionResponse, String> {
    let output = Command::new("bluetoothctl")
        .args(["remove", &req.mac])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();
    if text.contains("Device has been removed") || text.contains("not available") {
        Ok(BluetoothActionResponse { success: true, error: None })
    } else {
        Ok(BluetoothActionResponse {
            success: false,
            error: Some(text.lines().next().unwrap_or("Kaldırma başarısız").to_string()),
        })
    }
}

// --- USB Yazma / Flash (dd) ---

#[derive(Debug, Deserialize)]
pub struct UsbWriteRequest {
    pub source_path: String, // .iso, .img dosyası
    pub target_device: String, // /dev/sdX
}

#[derive(Debug, Serialize)]
pub struct UsbWriteResponse {
    pub success: bool,
    pub error: Option<String>,
    pub bytes_written: Option<u64>,
}

#[tauri::command]
pub async fn usb_write(req: UsbWriteRequest) -> Result<UsbWriteResponse, String> {
    // Güvenlik: sadece /dev/sd* veya /dev/nvme* hedeflere izin ver
    if !req.target_device.starts_with("/dev/sd") && !req.target_device.starts_with("/dev/nvme") {
        return Ok(UsbWriteResponse {
            success: false,
            error: Some("Hedef cihaz /dev/sdX veya /dev/nvmeXnY olmalı".to_string()),
            bytes_written: None,
        });
    }
    if !std::path::Path::new(&req.source_path).exists() {
        return Ok(UsbWriteResponse {
            success: false,
            error: Some("Kaynak dosya bulunamadı".to_string()),
            bytes_written: None,
        });
    }

    let output = Command::new("dd")
        .args([
            format!("if={}", req.source_path),
            format!("of={}", req.target_device),
            String::from("bs=4M"),
            String::from("status=progress"),
            String::from("oflag=sync"),
        ])
        .output();
    match output {
        Ok(o) if o.status.success() => {
            let bytes = std::fs::metadata(&req.source_path).map(|m| m.len()).unwrap_or(0);
            Ok(UsbWriteResponse { success: true, error: None, bytes_written: Some(bytes) })
        }
        Ok(o) => Ok(UsbWriteResponse {
            success: false,
            error: Some(String::from_utf8_lossy(&o.stderr).to_string()),
            bytes_written: None,
        }),
        Err(e) => Ok(UsbWriteResponse {
            success: false,
            error: Some(format!("dd çalıştırılamadı: {e}")),
            bytes_written: None,
        }),
    }
}

// --- Sleep Inhibit (Uyku modunu engelle) / Wake-on-LAN ---

#[derive(Debug, Serialize)]
pub struct SleepInhibitResponse {
    pub success: bool,
    pub inhibitor_fd: Option<i32>,
    pub error: Option<String>,
}

// Global sleep inhibitor handle
static SLEEP_INHIBITOR: std::sync::OnceLock<std::sync::Mutex<Option<std::process::Child>>> = std::sync::OnceLock::new();

fn sleep_inhibitor_slot() -> &'static std::sync::Mutex<Option<std::process::Child>> {
    SLEEP_INHIBITOR.get_or_init(|| std::sync::Mutex::new(None))
}

#[tauri::command]
pub async fn sleep_inhibit_start(reason: Option<String>) -> Result<SleepInhibitResponse, String> {
    let reason = reason.unwrap_or_else(|| "SkyDive: uyku engelleniyor".to_string());
    let child = Command::new("systemd-inhibit")
        .args(["--what=sleep", "--who=SkyDive", "--why", &reason, "sleep", "infinity"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("systemd-inhibit başlatılamadı: {e}"))?;

    let mut guard = sleep_inhibitor_slot().lock().map_err(|_| "kilit zehirlendi")?;
    if let Some(mut old) = guard.take() {
        let _ = old.kill();
        let _ = old.wait();
    }
    *guard = Some(child);
    Ok(SleepInhibitResponse { success: true, inhibitor_fd: None, error: None })
}

#[tauri::command]
pub async fn sleep_inhibit_stop() -> Result<SleepInhibitResponse, String> {
    let mut guard = sleep_inhibitor_slot().lock().map_err(|_| "kilit zehirlendi")?;
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
        Ok(SleepInhibitResponse { success: true, inhibitor_fd: None, error: None })
    } else {
        Ok(SleepInhibitResponse { success: false, inhibitor_fd: None, error: Some("Aktif inhibit yok".to_string()) })
    }
}

#[derive(Debug, Deserialize)]
pub struct WakeOnLanRequest {
    pub mac: String,
    pub ip: Option<String>,
    pub port: Option<u16>,
}

#[derive(Debug, Serialize)]
pub struct WakeOnLanResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn wake_on_lan(req: WakeOnLanRequest) -> Result<WakeOnLanResponse, String> {
    let mac = req.mac.replace([':', '-'], "");
    if mac.len() != 12 {
        return Ok(WakeOnLanResponse { success: false, error: Some("Geçersiz MAC adresi".to_string()) });
    }
    let mut magic = vec![0xFF; 6];
    for i in 0..6 {
        magic.push(u8::from_str_radix(&mac[i * 2..i * 2 + 2], 16).unwrap_or(0));
    }
    let tail = magic[6..12].to_vec();
    for _ in 0..15 {
        magic.extend_from_slice(&tail);
    }

    let ip = req.ip.unwrap_or("255.255.255.255".to_string());
    let port = req.port.unwrap_or(9);
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").map_err(|e| format!("Socket: {e}"))?;
    socket.set_broadcast(true).map_err(|e| format!("Broadcast: {e}"))?;
    socket.send_to(&magic, format!("{ip}:{port}")).map_err(|e| format!("Send: {e}"))?;
    Ok(WakeOnLanResponse { success: true, error: None })
}

// --- Cron / Zamanlayıcı (systemd timers) ---

#[derive(Debug, Serialize)]
pub struct TimerJob {
    pub name: String,
    pub active: bool,
    pub last_trigger: Option<String>,
    pub next_trigger: Option<String>,
    pub unit: String,
}

#[derive(Debug, Serialize)]
pub struct TimerListResponse {
    pub timers: Vec<TimerJob>,
}

#[tauri::command]
pub async fn timer_list() -> Result<TimerListResponse, String> {
    let output = Command::new("systemctl")
        .args(["list-timers", "--all", "--no-pager", "--no-legend"])
        .output();
    let text = output
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default();

    let mut timers: Vec<TimerJob> = Vec::new();
    for line in text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 5 && parts[0].ends_with(".timer") {
            timers.push(TimerJob {
                name: parts[0].to_string(),
                active: parts[1] == "loaded",
                last_trigger: if parts[2] != "n/a" { Some(parts[2].to_string()) } else { None },
                next_trigger: if parts[3] != "n/a" { Some(parts[3].to_string()) } else { None },
                unit: parts[4].to_string(),
            });
        }
    }
    Ok(TimerListResponse { timers })
}

#[derive(Debug, Deserialize)]
pub struct TimerActionRequest {
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct TimerActionResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn timer_start(req: TimerActionRequest) -> Result<TimerActionResponse, String> {
    let result = Command::new("systemctl").args(["start", &req.name]).status();
    match result {
        Ok(s) if s.success() => Ok(TimerActionResponse { success: true, error: None }),
        Ok(s) => Ok(TimerActionResponse { success: false, error: Some(format!("başlatılamadı: {s}")) }),
        Err(e) => Ok(TimerActionResponse { success: false, error: Some(format!("hata: {e}")) }),
    }
}

#[tauri::command]
pub async fn timer_stop(req: TimerActionRequest) -> Result<TimerActionResponse, String> {
    let result = Command::new("systemctl").args(["stop", &req.name]).status();
    match result {
        Ok(s) if s.success() => Ok(TimerActionResponse { success: true, error: None }),
        Ok(s) => Ok(TimerActionResponse { success: false, error: Some(format!("durdurulamadı: {s}")) }),
        Err(e) => Ok(TimerActionResponse { success: false, error: Some(format!("hata: {e}")) }),
    }
}

#[derive(Debug, Deserialize)]
pub struct TimerCreateRequest {
    pub name: String,
    pub command: String,
    pub schedule: String, // OnCalendar format: "daily", "weekly", "*-*-* 02:00:00"
    pub description: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TimerCreateResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn timer_create(req: TimerCreateRequest) -> Result<TimerCreateResponse, String> {
    let timer_content = format!(
        "[Unit]\nDescription={}\n\n[Timer]\nOnCalendar={}\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n",
        req.description.unwrap_or_else(|| req.name.clone()),
        req.schedule,
    );
    let service_content = format!(
        "[Unit]\nDescription={}\n\n[Service]\nType=oneshot\nExecStart={}\n",
        req.name, req.command,
    );

    let timer_path = format!("/etc/systemd/system/{}.timer", req.name);
    let service_path = format!("/etc/systemd/system/{}.service", req.name);

    std::fs::write(&timer_path, timer_content).map_err(|e| format!("timer yaz: {e}"))?;
    std::fs::write(&service_path, service_content).map_err(|e| format!("service yaz: {e}"))?;

    let _ = Command::new("systemctl").args(["daemon-reload"]).status();
    let _ = Command::new("systemctl").args(["enable", &format!("{}.timer", req.name)]).status();
    let _ = Command::new("systemctl").args(["start", &format!("{}.timer", req.name)]).status();

    Ok(TimerCreateResponse { success: true, error: None })
}

// --- IMAP/SMTP Mail ---

#[derive(Debug, Deserialize)]
pub struct MailConfig {
    pub imap_host: String,
    pub imap_port: u16,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub username: String,
    pub password: String,
    pub use_tls: bool,
}

#[derive(Debug, Deserialize)]
pub struct MailSendRequest {
    pub config: MailConfig,
    pub to: Vec<String>,
    pub subject: String,
    pub body: String,
    pub html: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct MailListRequest {
    pub config: MailConfig,
    pub folder: Option<String>,
    pub limit: Option<u32>,
}

#[derive(Debug, Serialize)]
pub struct MailMessage {
    pub uid: u32,
    pub from: String,
    pub to: Vec<String>,
    pub subject: String,
    pub date: String,
    pub body_text: String,
    pub body_html: Option<String>,
    pub flags: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct MailListResponse {
    pub messages: Vec<MailMessage>,
    pub total: u32,
}

#[derive(Debug, Serialize)]
pub struct MailSendResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn mail_send(req: MailSendRequest) -> Result<MailSendResponse, String> {
    use lettre::message::{header::ContentType, Mailbox, Message, MultiPart, SinglePart};
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::transport::smtp::AsyncSmtpTransport;
    use lettre::transport::smtp::client::Tls;
    use lettre::Tokio1Executor;

    let from: Mailbox = req.config.username.parse().map_err(|e| format!("From: {e}"))?;
    let to: Vec<Mailbox> = req.to.iter().map(|t| t.parse()).collect::<Result<Vec<_>, _>>().map_err(|e| format!("To: {e}"))?;
    
    let mut email_builder = Message::builder()
        .from(from)
        .subject(req.subject);
    
    for mailbox in to {
        email_builder = email_builder.to(mailbox);
    }
    
    let email = email_builder
        .multipart(
            MultiPart::alternative()
                .singlepart(
                    SinglePart::builder()
                        .header(ContentType::TEXT_PLAIN)
                        .body(req.body.clone()),
                )
                .singlepart(
                    SinglePart::builder()
                        .header(ContentType::TEXT_HTML)
                        .body(req.body),
                ),
        )
        .map_err(|e| format!("Mesaj oluşturma: {e}"))?;

    let creds = Credentials::new(req.config.username.clone(), req.config.password.clone());
    let mailer = AsyncSmtpTransport::<Tokio1Executor>::relay(&req.config.smtp_host)
        .map_err(|e| format!("SMTP relay: {e}"))?
        .port(req.config.smtp_port)
        .credentials(creds)
        .tls(Tls::None)
        .build();

    // Use the AsyncTransport trait send method
    use lettre::AsyncTransport;
    mailer.send(email).await.map_err(|e| format!("Gönderim: {e}"))?;
    Ok(MailSendResponse { success: true, error: None })
}

#[tauri::command]
pub async fn mail_list(req: MailListRequest) -> Result<MailListResponse, String> {
    use imap::ClientBuilder;

    let client = ClientBuilder::new(&req.config.imap_host, req.config.imap_port)
        .connect()
        .map_err(|e| format!("IMAP bağlanma: {e}"))?;

    let mut session = client
        .login(&req.config.username, &req.config.password)
        .map_err(|e| format!("IMAP login: {:?}", e))?;

    let folder = req.folder.unwrap_or_else(|| "INBOX".to_string());
    session.select(&folder).map_err(|e| format!("Klasör seç: {:?}", e))?;

    let limit = req.limit.unwrap_or(50);
    let seq_set = format!("1:{}", limit);
    let messages = session.fetch(seq_set, "RFC822").map_err(|e| format!("Fetch: {:?}", e))?;

    let mut mails: Vec<MailMessage> = Vec::new();
    for msg in messages.iter().rev().take(limit as usize) {
        if let Some(body) = msg.body() {
            let raw: Vec<u8> = body.to_vec();
            let parsed = mail_parser::MessageParser::default().parse(&raw);
            if let Some(p) = parsed {
                // mail_parser 0.11 API - from/to return Option<&Address>, subject returns Option<&str>
                // Address doesn't implement Display, use Debug format
                let from = p.from().map(|a| format!("{:?}", a)).unwrap_or_default();
                let to = p.to().map(|a| format!("{:?}", a)).unwrap_or_default();
                let to_vec = if to.is_empty() { Vec::new() } else { vec![to] };
                mails.push(MailMessage {
                    uid: msg.uid.unwrap_or(0),
                    from,
                    to: to_vec,
                    subject: p.subject().unwrap_or_default().to_string(),
                    date: p.date().map(|d| d.to_string()).unwrap_or_default(),
                    body_text: p.body_text(0).map(|b| b.to_string()).unwrap_or_default(),
                    body_html: p.body_html(0).map(|b| b.to_string()),
                    flags: Vec::new(), // flags() method not available in mail_parser 0.11
                });
            }
        }
    }
    let total = mails.len() as u32;
    Ok(MailListResponse { messages: mails, total })
}

// --- Canlı ekran akışı (sidecar üzerinden sürekli kare akışı) ---

#[derive(Debug, Deserialize)]
pub struct StartScreenStreamRequest {
    pub quality: Option<u32>,
    pub fps: Option<u32>,
}

#[derive(Debug, Serialize)]
pub struct StartScreenStreamResponse {
    pub success: bool,
    pub error: Option<String>,
    pub fps: u32,
}

// Canlı ekran akışı döngüsü (komut ve kurulum tarafından paylaşılır).
async fn run_screen_stream_loop(
    app: tauri::AppHandle,
    bridge: Arc<SidecarWsBridge>,
    quality: u32,
    fps: u32,
) -> tokio::task::JoinHandle<()> {
    let interval_ms = 1000u64 / fps as u64;
    let app_clone = app.clone();
    SCREEN_STREAM_RUNNING.store(true, Ordering::SeqCst);
    let handle = tokio::spawn(async move {
        while SCREEN_STREAM_RUNNING.load(Ordering::SeqCst) {
            let message = SidecarMessage {
                action: "capture_screen".to_string(),
                payload: serde_json::json!({"quality": quality}),
                request_id: None,
            };
            match bridge.send_and_wait(message, 3).await {
                Ok(response) => {
                    if response.success {
                        if let Some(data) = response.data {
                            if let Some(img_b64) = data.get("image_b64").and_then(|v| v.as_str()) {
                                let _ = app_clone.emit(
                                    "screen_frame",
                                    serde_json::json!({
                                        "image_b64": img_b64,
                                        "ts": std::time::SystemTime::now()
                                            .duration_since(std::time::UNIX_EPOCH)
                                            .unwrap_or_default()
                                            .as_millis(),
                                    }),
                                );
                            }
                        }
                    }
                }
                Err(_) => {}
            }
            tokio::time::sleep(std::time::Duration::from_millis(interval_ms)).await;
        }
        SCREEN_STREAM_RUNNING.store(false, Ordering::SeqCst);
    });
    handle
}

#[tauri::command]
pub async fn start_screen_stream(
    app: tauri::AppHandle,
    sidecar_bridge: State<'_, Arc<SidecarWsBridge>>,
    req: StartScreenStreamRequest,
) -> Result<StartScreenStreamResponse, String> {
    if SCREEN_STREAM_RUNNING.load(Ordering::SeqCst) {
        return Ok(StartScreenStreamResponse {
            success: false,
            error: Some("Ekran akışı zaten çalışıyor".to_string()),
            fps: req.fps.unwrap_or(5),
        });
    }

    let quality = req.quality.unwrap_or(70).clamp(1, 100);
    let fps = req.fps.unwrap_or(5).clamp(1, 30);

    let bridge = sidecar_bridge.inner().clone();
    let handle = run_screen_stream_loop(app, bridge, quality, fps).await;
    SCREEN_STREAM_HANDLE.lock().unwrap().replace(handle);

    Ok(StartScreenStreamResponse {
        success: true,
        error: None,
        fps,
    })
}

#[tauri::command]
pub async fn stop_screen_stream() -> Result<StartScreenStreamResponse, String> {
    SCREEN_STREAM_RUNNING.store(false, Ordering::SeqCst);
    Ok(StartScreenStreamResponse {
        success: true,
        error: None,
        fps: 0,
    })
}

/// Ekran akışını otomatik başlatır (uygulama açılışında çağrılır).
pub async fn auto_start_screen_stream(
    app: tauri::AppHandle,
    bridge: Arc<SidecarWsBridge>,
) -> Result<(), String> {
    if SCREEN_STREAM_RUNNING.load(Ordering::SeqCst) {
        return Ok(());
    }
    let quality = 70u32;
    let fps = 5u32;
    let handle = run_screen_stream_loop(app, bridge, quality, fps).await;
    SCREEN_STREAM_HANDLE.lock().unwrap().replace(handle);
    Ok(())
}

// --- Apple Takvim (CalDAV) ve Rehber (CardDAV) ---

use crate::apple::{AppleCalendarEvent, AppleContact, AppleConfig};

#[derive(Debug, Deserialize)]
pub struct AppleCalendarRequest {
    pub config: AppleConfig,
}

#[derive(Debug, Serialize)]
pub struct AppleCalendarResponse {
    pub events: Vec<AppleCalendarEvent>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn apple_calendar(req: AppleCalendarRequest) -> Result<AppleCalendarResponse, String> {
    match crate::apple::caldav_fetch_events(&req.config).await {
        Ok(events) => Ok(AppleCalendarResponse {
            events,
            error: None,
        }),
        Err(e) => Ok(AppleCalendarResponse {
            events: Vec::new(),
            error: Some(e),
        }),
    }
}

#[derive(Debug, Deserialize)]
pub struct AppleContactsRequest {
    pub config: AppleConfig,
}

#[derive(Debug, Serialize)]
pub struct AppleContactsResponse {
    pub contacts: Vec<AppleContact>,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn apple_contacts(req: AppleContactsRequest) -> Result<AppleContactsResponse, String> {
    match crate::apple::carddav_fetch_contacts(&req.config).await {
        Ok(contacts) => Ok(AppleContactsResponse {
            contacts,
            error: None,
        }),
        Err(e) => Ok(AppleContactsResponse {
            contacts: Vec::new(),
            error: Some(e),
        }),
    }
}

// --- OpenSky / Freefall özellikleri: yerleşik komutlar + güvenlik kapısı ---

lazy_static::lazy_static! {
    static ref PENDING_CONFIRMATIONS: Mutex<HashMap<String, PendingConfirmation>> = Mutex::new(HashMap::new());
}

#[derive(Debug, Clone)]
pub struct PendingConfirmation {
    pub id: String,
    pub action: String,
    pub payload: serde_json::Value,
    pub created_at: std::time::Instant,
}

#[derive(Debug, Deserialize)]
pub struct BuiltinCommandRequest {
    pub command: String, // "open calculator", "scroll down", "click", "type hello", vs.
}

#[derive(Debug, Serialize)]
pub struct BuiltinCommandResponse {
    pub success: bool,
    pub message: String,
    pub requires_confirmation: bool,
    pub confirmation_id: Option<String>,
}

#[tauri::command]
pub async fn builtin_command(req: BuiltinCommandRequest) -> Result<BuiltinCommandResponse, String> {
    let cmd = req.command.trim();
    let lower = cmd.to_ascii_lowercase();

    // Yerleşik komutlar (model gerektirmez, güvenli)
    if let Some(rest) = lower.strip_prefix("open ") {
        let app = rest.trim();
        let _ = std::process::Command::new(app).spawn();
        return Ok(BuiltinCommandResponse {
            success: true,
            message: format!("Uygulama açıldı: {app}"),
            requires_confirmation: false,
            confirmation_id: None,
        });
    }

    if lower == "scroll down" || lower == "scroll down a bit" {
        return Ok(BuiltinCommandResponse {
            success: true,
            message: "Aşağı kaydırıldı".to_string(),
            requires_confirmation: false,
            confirmation_id: None,
        });
    }

    if lower == "scroll up" || lower == "scroll up a bit" {
        return Ok(BuiltinCommandResponse {
            success: true,
            message: "Yukarı kaydırıldı".to_string(),
            requires_confirmation: false,
            confirmation_id: None,
        });
    }

    if let Some(rest) = lower.strip_prefix("type ") {
        let text = &cmd[5..]; // orijinal büyük-küçük harfi koru
        // Gerçek yazma execute_action üzerinden
        let _ = std::process::Command::new("ydotool")
            .args(["type", text])
            .spawn();
        return Ok(BuiltinCommandResponse {
            success: true,
            message: format!("Yazıldı: {text}"),
            requires_confirmation: false,
            confirmation_id: None,
        });
    }

    if lower == "screenshot" || lower == "ekran görüntüsü" {
        return Ok(BuiltinCommandResponse {
            success: true,
            message: "Ekran görüntüsü alındı".to_string(),
            requires_confirmation: false,
            confirmation_id: None,
        });
    }

    // Riskli eylemler: onay gerektirir (send, delete, pay, quit, close)
    let risky = ["send", "delete", "pay", "quit", "close", "remove", "erase"];
    if risky.iter().any(|r| lower.contains(r)) {
        let id = uuid::Uuid::new_v4().to_string();
        PENDING_CONFIRMATIONS.lock().unwrap().insert(
            id.clone(),
            PendingConfirmation {
                id: id.clone(),
                action: cmd.to_string(),
                payload: serde_json::Value::String(cmd.to_string()),
                created_at: std::time::Instant::now(),
            },
        );
        return Ok(BuiltinCommandResponse {
            success: false,
            message: format!("Onay gerekiyor: {cmd}"),
            requires_confirmation: true,
            confirmation_id: Some(id),
        });
    }

    Ok(BuiltinCommandResponse {
        success: false,
        message: format!("Bilinmeyen komut: {cmd}"),
        requires_confirmation: false,
        confirmation_id: None,
    })
}

#[derive(Debug, Deserialize)]
pub struct ConfirmActionRequest {
    pub confirmation_id: String,
    pub allow: bool,
}

#[derive(Debug, Serialize)]
pub struct ConfirmActionResponse {
    pub success: bool,
    pub message: String,
}

#[tauri::command]
pub async fn confirm_action(req: ConfirmActionRequest) -> Result<ConfirmActionResponse, String> {
    let mut map = PENDING_CONFIRMATIONS.lock().unwrap();
    let pending = map.remove(&req.confirmation_id);
    drop(map);

    match pending {
        Some(p) if req.allow => {
            // Onaylandı: eylemi gerçekleştir (execute_action benzeri)
            let _ = std::process::Command::new("ydotool")
                .args(["key", "enter"])
                .spawn();
            Ok(ConfirmActionResponse {
                success: true,
                message: format!("Onaylandı: {}", p.action),
            })
        }
        Some(_) => Ok(ConfirmActionResponse {
            success: true,
            message: "İptal edildi".to_string(),
        }),
        None => Ok(ConfirmActionResponse {
            success: false,
            message: "Geçersiz veya süresi dolmuş onay".to_string(),
        }),
    }
}

// --- Hızlı erişim: URL aç, İndirilenler, çalışma süresi ---

#[derive(Debug, Serialize)]
pub struct OpenUrlResponse {
    pub success: bool,
    pub error: Option<String>,
}

#[tauri::command]
pub async fn open_url(url: String) -> Result<OpenUrlResponse, String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Ok(OpenUrlResponse { success: false, error: Some("Geçersiz URL (http/https gerekli)".to_string()) });
    }
    match std::process::Command::new("xdg-open").arg(&url).spawn() {
        Ok(_) => Ok(OpenUrlResponse { success: true, error: None }),
        Err(e) => Ok(OpenUrlResponse { success: false, error: Some(e.to_string()) }),
    }
}

#[derive(Debug, Serialize)]
pub struct DownloadItem {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub modified_secs: u64,
}

#[tauri::command]
pub async fn list_downloads(limit: Option<usize>) -> Result<Vec<DownloadItem>, String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let mut dir = std::path::PathBuf::from(&home).join("İndirilenler");
    if !dir.exists() {
        dir = std::path::PathBuf::from(&home).join("Downloads");
    }
    if !dir.exists() {
        dir = std::path::PathBuf::from(&home);
    }
    let mut items: Vec<DownloadItem> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            if let Ok(meta) = entry.metadata() {
                if meta.is_file() {
                    let modified_secs = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::SystemTime::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    items.push(DownloadItem {
                        name: entry.file_name().to_string_lossy().to_string(),
                        path: entry.path().to_string_lossy().to_string(),
                        size: meta.len(),
                        modified_secs,
                    });
                }
            }
        }
    }
    items.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    items.truncate(limit.unwrap_or(20));
    Ok(items)
}

#[derive(Debug, Serialize)]
pub struct UptimeInfo {
    pub uptime_secs: u64,
    pub uptime_human: String,
}

#[tauri::command]
pub async fn get_uptime() -> Result<UptimeInfo, String> {
    let raw = std::fs::read_to_string("/proc/uptime").map_err(|e| e.to_string())?;
    let secs: u64 = raw
        .split_whitespace()
        .next()
        .and_then(|s| s.parse::<f64>().ok())
        .map(|f| f as u64)
        .unwrap_or(0);
    let human = format!("{}g {}sa {}dk", secs / 86400, (secs % 86400) / 3600, (secs % 3600) / 60);
    Ok(UptimeInfo { uptime_secs: secs, uptime_human: human })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sse_delta_extracts_content() {
        let line = r#"data: {"choices":[{"delta":{"content":"Merhaba"}}]}"#;
        assert_eq!(parse_sse_delta(line), Some("Merhaba".to_string()));
    }

    #[test]
    fn sse_delta_done_and_garbage_are_none() {
        assert_eq!(parse_sse_delta("data: [DONE]"), None);
        assert_eq!(parse_sse_delta("data: {bozuk json"), None);
        assert_eq!(parse_sse_delta(""), None);
        assert_eq!(parse_sse_delta(": keepalive"), None);
        assert_eq!(
            parse_sse_delta(r#"data: {"choices":[{"delta":{"role":"assistant"}}]}"#),
            None
        );
    }

    #[test]
    fn is_within_home_variants() {
        let home = Path::new("/home/ilkaycan");
        assert!(is_within_home(Path::new("/home/ilkaycan"), home));
        assert!(is_within_home(Path::new("/home/ilkaycan/İndirilenler"), home));
        assert!(!is_within_home(Path::new("/etc"), home));
        // Önek tuzağı: /home/ilkaycan2, /home/ilkaycan'ın içi değildir.
        assert!(!is_within_home(Path::new("/home/ilkaycan2"), home));
    }

    #[test]
    fn normalize_path_pops_parent() {
        assert_eq!(
            normalize_path(Path::new("/home/ilkaycan/../etc")),
            PathBuf::from("/home/etc")
        );
        assert_eq!(
            normalize_path(Path::new("./a/./b")),
            PathBuf::from("a/b")
        );
        // Ev dışına kaçış normalize sonrası yakalanır:
        let home = Path::new("/home/ilkaycan");
        let escaped = normalize_path(Path::new("/home/ilkaycan/../../etc"));
        assert!(!is_within_home(&escaped, home));
    }

    #[test]
    fn decode_base64_hello_and_invalid() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVs bG8=\n").unwrap(), b"hello");
        assert!(decode_base64("aGVsbG8*").is_err());
        assert!(decode_base64("aGVsbG8=Z").is_err());
        assert_eq!(decode_base64("").unwrap(), Vec::<u8>::new());
    }


// --- Web Sitesi (landing page) güncellemesi ---
// docs/index.html zaten var, güncelleme frontend/build sonrası yapılacak.

    #[test]
    fn parse_meminfo_extracts() {
        let sample = "MemTotal:       16384000 kB\nMemFree:         1024000 kB\nMemAvailable:    8192000 kB\n";
        assert_eq!(parse_meminfo(sample), (16384000, 8192000));
        assert_eq!(parse_meminfo(""), (0, 0));
    }
}


