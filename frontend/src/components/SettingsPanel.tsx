import { useEffect, useState } from "react";
import { CheckIcon, GearIcon, LinkIcon, SpinnerIcon, XIcon } from "./icons";
import {
  getModelSettings,
  saveModelSettings,
  testModelConnection,
  type TestConnectionResult,
} from "../lib/api";

type PresetId = "openai" | "nvidia" | "ollama" | "custom";

const PRESETS: Record<
  PresetId,
  { label: string; baseUrl: string; model: string; hint: string }
> = {
  openai: {
    label: "OpenAI (veya uyumlu API)",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hint: "OpenAI; OpenRouter, Groq gibi OpenAI uyumlu servisler de bu şablonla çalışır, Base URL'yi değiştirmen yeterli.",
  },
  nvidia: {
    label: "NVIDIA (NIM)",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    model: "meta/llama-3.1-8b-instruct",
    hint: "NVIDIA NIM / build.nvidia.com API'si. Anahtarını NVIDIA geliştirici sayfasından al (nvapi-... ile başlar).",
  },
  ollama: {
    label: "Ollama (yerel)",
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "llama3.1",
    hint: "Yerel Ollama. Önce `ollama serve` çalıştırmalısın; API anahtarı gerekmez.",
  },
  custom: {
    label: "Özel endpoint",
    baseUrl: "",
    model: "",
    hint: "OpenAI uyumlu herhangi bir endpoint. LM Studio için: http://127.0.0.1:1234/v1",
  },
};

function inferPreset(baseUrl: string): PresetId {
  if (baseUrl.startsWith("https://api.openai.com")) return "openai";
  if (baseUrl.includes("nvidia")) return "nvidia";
  if (baseUrl.includes("11434")) return "ollama";
  return "custom";
}

interface SettingsPanelProps {
  onClose: () => void;
}

export default function SettingsPanel({ onClose }: SettingsPanelProps) {
  const [preset, setPreset] = useState<PresetId>("openai");
  const [baseUrl, setBaseUrl] = useState(PRESETS.openai.baseUrl);
  const [model, setModel] = useState(PRESETS.openai.model);
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyHint, setApiKeyHint] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    getModelSettings()
      .then((s) => {
        if (cancelled) return;
        if (s.base_url) setBaseUrl(s.base_url);
        if (s.model) setModel(s.model);
        setPreset(inferPreset(s.base_url));
        setHasApiKey(s.has_api_key);
        setApiKeyHint(s.api_key_hint);
      })
      .catch(() => {
        // Running outside Tauri (browser preview) — keep preset defaults.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePreset = (id: PresetId) => {
    setPreset(id);
    setTestResult(null);
    setSaveMsg(null);
    if (id !== "custom") {
      setBaseUrl(PRESETS[id].baseUrl);
      setModel(PRESETS[id].model);
    }
  };

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setError(null);
    setTestResult(null);
    setSaveMsg(null);
    try {
      const result = await testModelConnection({
        baseUrl,
        apiKey: apiKey || undefined,
      });
      setTestResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    setSaveMsg(null);
    try {
      const saved = await saveModelSettings({
        baseUrl,
        model,
        apiKey: clearKey ? "" : apiKey || undefined,
      });
      setHasApiKey(saved.has_api_key);
      setApiKeyHint(saved.api_key_hint);
      setApiKey("");
      setClearKey(false);
      setSaveMsg("Ayarlar kaydedildi. Sohbet artık bu modele bağlanacak.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const busy = loading || saving || testing;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Ayarlar"
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-cockpit"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-signal text-ink-950">
              <GearIcon className="h-[18px] w-[18px]" />
            </span>
            <div className="leading-tight">
              <h2 className="text-sm font-bold text-white">Ayarlar</h2>
              <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-slate-500">
                Model bağlantısı
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Ayarları kapat"
            className="icon-btn"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <section aria-label="Model bağlantısı" className="space-y-4">
            <div>
              <label htmlFor="sp-provider" className="field-label">
                Sağlayıcı
              </label>
              <select
                id="sp-provider"
                className="field-input"
                value={preset}
                onChange={(e) => handlePreset(e.target.value as PresetId)}
                disabled={busy}
              >
                {(Object.keys(PRESETS) as PresetId[]).map((id) => (
                  <option key={id} value={id}>
                    {PRESETS[id].label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500">{PRESETS[preset].hint}</p>
            </div>

            <div>
              <label htmlFor="sp-base-url" className="field-label">
                Base URL
              </label>
              <input
                id="sp-base-url"
                type="url"
                className="field-input font-mono text-xs"
                placeholder="https://api.openai.com/v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div>
              <label htmlFor="sp-model" className="field-label">
                Model
              </label>
              <input
                id="sp-model"
                type="text"
                className="field-input font-mono text-xs"
                placeholder="gpt-4o-mini veya llama3.1"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div>
              <label htmlFor="sp-api-key" className="field-label">
                API Anahtarı
              </label>
              <input
                id="sp-api-key"
                type="password"
                className="field-input font-mono text-xs"
                placeholder={
                  hasApiKey
                    ? `Kayıtlı anahtar (${apiKeyHint}) — değiştirmek için yaz`
                    : "sk-... (yerel modeller için boş bırak)"
                }
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                disabled={busy || clearKey}
                autoComplete="off"
                spellCheck={false}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      hasApiKey ? "bg-emerald-400" : "bg-slate-600"
                    }`}
                  />
                  {hasApiKey
                    ? `Anahtar kayıtlı (${apiKeyHint})`
                    : "Kayıtlı anahtar yok — yerel modeller için gerekmez"}
                </span>
                {hasApiKey && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-400">
                    <input
                      type="checkbox"
                      checked={clearKey}
                      onChange={(e) => setClearKey(e.target.checked)}
                      disabled={busy}
                      className="h-3.5 w-3.5 accent-amber-400"
                    />
                    Kayıtlı anahtarı sil
                  </label>
                )}
              </div>
            </div>

            {/* Test result */}
            {testResult && (
              <div
                role="status"
                className={`animate-fade-up rounded-lg border px-3.5 py-3 text-sm ${
                  testResult.ok
                    ? "border-emerald-400/30 bg-emerald-400/[0.07] text-emerald-200"
                    : "border-red-400/30 bg-red-400/[0.07] text-red-200"
                }`}
              >
                <p className="flex items-center gap-2">
                  {testResult.ok ? (
                    <CheckIcon className="h-4 w-4 shrink-0" />
                  ) : (
                    <XIcon className="h-4 w-4 shrink-0" />
                  )}
                  <span className="break-words">{testResult.message}</span>
                </p>
                {testResult.models.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {testResult.models.slice(0, 20).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModel(m)}
                        title="Bu modeli kullan"
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                          model === m
                            ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                            : "border-white/15 bg-white/[0.04] text-slate-300 hover:border-white/30"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
                {testResult.models.length > 0 && (
                  <p className="mt-2 text-[11px] text-slate-400">
                    Modele tıklamak onu Model alanına yazar.
                  </p>
                )}
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-red-300">
                {error}
              </p>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={busy}
                className="btn-ghost"
              >
                {testing ? (
                  <SpinnerIcon className="h-4 w-4" />
                ) : (
                  <LinkIcon className="h-4 w-4" />
                )}
                {testing ? "Test ediliyor…" : "Bağlantıyı Test Et"}
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={busy}
                className="btn-signal"
              >
                {saving ? <SpinnerIcon className="h-4 w-4" /> : <CheckIcon className="h-4 w-4" />}
                {saving ? "Kaydediliyor…" : "Kaydet"}
              </button>
              {saveMsg && (
                <span className="animate-fade-up inline-flex items-center gap-1.5 text-xs text-emerald-300">
                  <CheckIcon className="h-3.5 w-3.5" />
                  {saveMsg}
                </span>
              )}
            </div>

            {loading && (
              <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-600">
                Kayıtlı ayarlar yükleniyor…
              </p>
            )}
          </section>

          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3.5 text-xs leading-relaxed text-slate-400">
            <p>
              Kaydedilen model, sohbet mesajlarına{" "}
              <span className="font-mono text-slate-300">/chat/completions</span>{" "}
              üzerinden doğrudan cevap verir. Ekran yakalama ve masaüstü
              aksiyonları ayrıca Python sidecar ister.
            </p>
            <p className="mt-2 font-mono text-[11px] text-slate-500">
              ~/.config/skydive-linux/settings.json
            </p>
          </div>
        </div>

        <p className="shrink-0 border-t border-white/[0.07] px-5 py-2.5 text-center font-mono text-[10px] uppercase tracking-wider text-slate-600">
          Kapatmak için Esc veya dışarı tıkla
        </p>
      </div>
    </div>
  );
}
