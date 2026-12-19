//! Persisted user settings (model connection).
//!
//! Stored as JSON at `$XDG_CONFIG_HOME/skydive-linux/settings.json`
//! (falling back to `~/.config/skydive-linux/settings.json`). The file is
//! written with serde_json; the API key lives only on disk and in memory —
//! the frontend only ever receives a masked hint, never the full key.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::RwLock;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct AppSettings {
    pub base_url: String,
    pub model: String,
    pub api_key: String,
}

/// Trim whitespace and any trailing slashes from a base URL, so callers can
/// safely append `/models` or `/chat/completions`.
pub fn normalize_base_url(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

/// Masked hint for a stored API key, e.g. "••••1234". Short keys are fully
/// masked; empty keys produce an empty hint.
pub fn api_key_hint(key: &str) -> String {
    let count = key.chars().count();
    if count == 0 {
        return String::new();
    }
    if count <= 4 {
        return "••••".to_string();
    }
    let tail: String = key.chars().skip(count - 4).collect();
    format!("••••{tail}")
}

impl AppSettings {
    /// Apply a settings update. `api_key: None` keeps the stored key,
    /// `Some("")` clears it, `Some(k)` replaces it.
    pub fn apply(
        &mut self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
    ) -> Result<(), String> {
        let normalized = normalize_base_url(base_url);
        if !normalized.is_empty()
            && !normalized.starts_with("http://")
            && !normalized.starts_with("https://")
        {
            return Err(format!(
                "Base URL http:// veya https:// ile başlamalı: {normalized}"
            ));
        }
        self.base_url = normalized;
        self.model = model.trim().to_string();
        if let Some(k) = api_key {
            self.api_key = k.trim().to_string();
        }
        Ok(())
    }

    /// A model is usable when both an endpoint and a model name are set.
    pub fn is_model_configured(&self) -> bool {
        !self.base_url.is_empty() && !self.model.is_empty()
    }

    pub fn load_from(path: &Path) -> Self {
        match std::fs::read_to_string(path) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => Self::default(),
        }
    }

    pub fn save_to(&self, path: &Path) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Ayar klasörü oluşturulamadı: {e}"))?;
        }
        let text = serde_json::to_string_pretty(self)
            .map_err(|e| format!("Ayarlar serileştirilemedi: {e}"))?;
        std::fs::write(path, text).map_err(|e| format!("Ayarlar yazılamadı: {e}"))
    }
}

/// Settings as exposed to the frontend — never includes the full API key.
#[derive(Debug, Clone, Serialize)]
pub struct ModelSettingsView {
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub api_key_hint: String,
}

impl From<&AppSettings> for ModelSettingsView {
    fn from(s: &AppSettings) -> Self {
        Self {
            base_url: s.base_url.clone(),
            model: s.model.clone(),
            has_api_key: !s.api_key.is_empty(),
            api_key_hint: api_key_hint(&s.api_key),
        }
    }
}

/// Tauri-managed settings state: in-memory copy backed by the JSON file.
pub struct ModelSettingsState {
    inner: RwLock<AppSettings>,
    path: PathBuf,
}

impl ModelSettingsState {
    pub fn new() -> Self {
        let path = default_config_path();
        Self {
            inner: RwLock::new(AppSettings::load_from(&path)),
            path,
        }
    }

    pub fn snapshot(&self) -> AppSettings {
        self.inner
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn update(
        &self,
        base_url: &str,
        model: &str,
        api_key: Option<&str>,
    ) -> Result<AppSettings, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "Ayar kilidi zehirlendi".to_string())?;
        guard.apply(base_url, model, api_key)?;
        let snap = guard.clone();
        drop(guard);
        snap.save_to(&self.path)?;
        Ok(snap)
    }
}

pub fn default_config_path() -> PathBuf {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            return PathBuf::from(xdg).join("skydive-linux").join("settings.json");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return PathBuf::from(home)
                .join(".config")
                .join("skydive-linux")
                .join("settings.json");
        }
    }
    PathBuf::from("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_strips_trailing_slashes_and_space() {
        assert_eq!(
            normalize_base_url("  https://api.openai.com/v1///  "),
            "https://api.openai.com/v1"
        );
        assert_eq!(normalize_base_url("http://127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1");
        assert_eq!(normalize_base_url(""), "");
    }

    #[test]
    fn hint_masks_key_but_keeps_last_four() {
        assert_eq!(api_key_hint(""), "");
        assert_eq!(api_key_hint("abc"), "••••");
        assert_eq!(api_key_hint("abcd"), "••••");
        assert_eq!(api_key_hint("sk-secret-1234"), "••••1234");
    }

    #[test]
    fn apply_keeps_key_on_none_and_clears_on_empty() {
        let mut s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "skold".into(),
        };
        s.apply("http://127.0.0.1:11434/v1/", "llama3.1", None).unwrap();
        assert_eq!(s.api_key, "skold");
        assert_eq!(s.base_url, "http://127.0.0.1:11434/v1");
        s.apply("http://127.0.0.1:11434/v1", "llama3.1", Some("")).unwrap();
        assert_eq!(s.api_key, "");
        s.apply("http://127.0.0.1:11434/v1", "llama3.1", Some("newkey")).unwrap();
        assert_eq!(s.api_key, "newkey");
    }

    #[test]
    fn apply_rejects_non_http_base_url() {
        let mut s = AppSettings::default();
        assert!(s.apply("api.openai.com/v1", "m", None).is_err());
        assert!(s.apply("", "m", None).is_ok());
        assert!(s.apply("https://example.com/v1", "m", None).is_ok());
    }

    #[test]
    fn save_and_load_roundtrip() {
        let path = std::env::temp_dir().join(format!(
            "skydive-settings-test-{}.json",
            std::process::id()
        ));
        let s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "sk-testkey".into(),
        };
        s.save_to(&path).unwrap();
        let loaded = AppSettings::load_from(&path);
        assert_eq!(loaded.base_url, s.base_url);
        assert_eq!(loaded.model, s.model);
        assert_eq!(loaded.api_key, s.api_key);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn load_missing_file_gives_defaults() {
        let loaded = AppSettings::load_from(Path::new("/nonexistent/skydive/nope.json"));
        assert!(!loaded.is_model_configured());
    }

    #[test]
    fn view_never_exposes_full_key() {
        let s = AppSettings {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            api_key: "sk-verysecret-9876".into(),
        };
        let v = ModelSettingsView::from(&s);
        assert!(v.has_api_key);
        assert_eq!(v.api_key_hint, "••••9876");
        let text = serde_json::to_string(&v).unwrap();
        assert!(!text.contains("verysecret"));
    }
}
