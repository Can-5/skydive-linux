import { useEffect, useState } from "react";
import { CheckIcon, GearIcon, LinkIcon, SpinnerIcon, XIcon } from "./icons";
import {
  botStart,
  botStatus,
  botStop,
  getModelSettings,
  saveModelSettings,
  testModelConnection,
  mcpList,
  mcpAdd,
  mcpRemove,
  mcpConnect,
  browserNavigate,
  getSystemSummary,
  type TestConnectionResult,
  type SystemSummary,
  type McpServerConfig,
} from "../lib/api";

type PresetId =
  | "openai"
  | "nvidia"
  | "groq"
  | "openrouter"
  | "deepseek"
  | "mistral"
  | "ollama"
  | "lmstudio"
  | "custom";

const PRESETS: Record<
  PresetId,
  { label: string; baseUrl: string; model: string; hint: string }
> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hint: "OpenAI API'si. Anahtarın platform.openai.com üzerinden alınır (sk-... ile başlar).",
  },
  groq: {
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    hint: "Groq hızlı çıkarım API'si. Anahtar: console.groq.com (gsk_... ile başlar).",
  },
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    hint: "Tek anahtarla birçok model. Anahtar: openrouter.ai (sk-or-... ile başlar). Model alanına sağlayıcı/model yazılır, örn. anthropic/claude-sonnet-4.",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    hint: "DeepSeek API'si (ucuz ve güçlü). Anahtar: platform.deepseek.com.",
  },
  mistral: {
    label: "Mistral AI",
    baseUrl: "https://api.mistral.ai/v1",
    model: "mistral-small-latest",
    hint: "Mistral AI API'si. Anahtar: console.mistral.ai.",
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
  lmstudio: {
    label: "LM Studio (yerel)",
    baseUrl: "http://127.0.0.1:1234/v1",
    model: "yerel-model",
    hint: "LM Studio'yu başlatıp yerel sunucuyu aç (Server sekmesi → Start Server). Model alanına yüklediğin modelin adını yaz.",
  },
  custom: {
    label: "Özel endpoint",
    baseUrl: "",
    model: "",
    hint: "OpenAI uyumlu herhangi bir endpoint. Base URL, model ve anahtarı kendin yaz.",
  },
};

function inferPreset(baseUrl: string): PresetId {
  if (baseUrl.startsWith("https://api.openai.com")) return "openai";
  if (baseUrl.includes("groq")) return "groq";
  if (baseUrl.includes("openrouter")) return "openrouter";
  if (baseUrl.includes("deepseek")) return "deepseek";
  if (baseUrl.includes("mistral")) return "mistral";
  if (baseUrl.includes("nvidia")) return "nvidia";
  if (baseUrl.includes("1234")) return "lmstudio";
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
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(1024);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [botRunning, setBotRunning] = useState<boolean | null>(null);
  const [botBusy, setBotBusy] = useState(false);
  const [botMsg, setBotMsg] = useState<string | null>(null);

  // MCP
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpMsg, setMcpMsg] = useState<string | null>(null);
  const [newMcpName, setNewMcpName] = useState("");
  const [newMcpCommand, setNewMcpCommand] = useState("");
  const [newMcpArgs, setNewMcpArgs] = useState("");
  const [mcpOpen, setMcpOpen] = useState(false);

  // Sistem Özeti
  const [sysSummary, setSysSummary] = useState<SystemSummary | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);

  // Dahili Tarayıcı
  const [browserUrl, setBrowserUrl] = useState("https://duckduckgo.com");
  const [browserBusy, setBrowserBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    botStatus()
      .then((s) => {
        if (!cancelled) setBotRunning(s.running);
      })
      .catch(() => {
        if (!cancelled) setBotRunning(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleBotStart = async () => {
    setBotBusy(true);
    setBotMsg(null);
    try {
      const res = await botStart();
      setBotRunning(res.running);
      setBotMsg(
        res.success
          ? "Bot başlatıldı (sidecar arka planda çalışıyor)."
          : `Başlatılamadı: ${res.error ?? "bilinmeyen hata"}`
      );
    } catch (err) {
      setBotRunning(false);
      setBotMsg(`Başlatılamadı: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBotBusy(false);
    }
  };

  const handleBotStop = async () => {
    setBotBusy(true);
    setBotMsg(null);
    try {
      const res = await botStop();
      setBotRunning(res.running);
      setBotMsg(
        res.success
          ? "Bot durduruldu."
          : `Durdurulamadı: ${res.error ?? "bilinmeyen hata"}`
      );
    } catch (err) {
      setBotMsg(`Durdurulamadı: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBotBusy(false);
    }
  };

  // MCP handlers
  const loadMcp = async () => {
    try {
      const res = await mcpList();
      setMcpServers(res.servers);
    } catch (err) {
      setMcpMsg(`Yüklenemedi: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleMcpAdd = async () => {
    if (!newMcpName.trim() || !newMcpCommand.trim()) return;
    setMcpBusy(true);
    setMcpMsg(null);
    try {
      const args = newMcpArgs.trim() ? newMcpArgs.split(/\s+/).filter(Boolean) : [];
      const res = await mcpAdd({
        name: newMcpName.trim(),
        command: newMcpCommand.trim(),
        args,
        env: undefined,
        enabled: true,
      });
      if (res.success) {
        setMcpMsg("MCP sunucusu eklendi.");
        setNewMcpName("");
        setNewMcpCommand("");
        setNewMcpArgs("");
        loadMcp();
      } else {
        setMcpMsg(`Eklenemedi: ${res.error ?? "bilinmeyen hata"}`);
      }
    } catch (err) {
      setMcpMsg(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleMcpRemove = async (name: string) => {
    setMcpBusy(true);
    try {
      const res = await mcpRemove(name);
      if (res.success) {
        setMcpMsg("Sunucu silindi.");
        loadMcp();
      } else {
        setMcpMsg(`Silinemedi: ${res.error ?? "bilinmeyen hata"}`);
      }
    } catch (err) {
      setMcpMsg(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(false);
    }
  };

  const handleMcpConnect = async (name: string) => {
    setMcpBusy(true);
    try {
      const res = await mcpConnect(name);
      setMcpMsg(res.success ? "Bağlanıyor..." : `Bağlanamadı: ${res.error ?? "hata"}`);
    } catch (err) {
      setMcpMsg(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setMcpBusy(false);
    }
  };

  // Sistem Özeti
  const loadSummary = async () => {
    setSummaryBusy(true);
    try {
      const res = await getSystemSummary();
      setSysSummary(res);
    } catch (err) {
      console.error("Özet yüklenemedi:", err);
    } finally {
      setSummaryBusy(false);
    }
  };

  // Tarayıcı
  const handleBrowserGo = async () => {
    if (!browserUrl.trim()) return;
    setBrowserBusy(true);
    try {
      const res = await browserNavigate({ url: browserUrl.trim() });
      if (!res.success) alert(`Açılamadı: ${res.error}`);
    } catch (err) {
      alert(`Hata: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBrowserBusy(false);
    }
  };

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
        setTemperature(typeof s.temperature === "number" ? s.temperature : 0.7);
        setMaxTokens(typeof s.max_tokens === "number" && s.max_tokens > 0 ? s.max_tokens : 1024);
        setSystemPrompt(s.system_prompt ?? "");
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
        temperature,
        maxTokens,
        systemPrompt,
      });
      setHasApiKey(saved.has_api_key);
      setApiKeyHint(saved.api_key_hint);
      setTemperature(typeof saved.temperature === "number" ? saved.temperature : temperature);
      setMaxTokens(
        typeof saved.max_tokens === "number" && saved.max_tokens > 0 ? saved.max_tokens : maxTokens,
      );
      setSystemPrompt(saved.system_prompt ?? systemPrompt);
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

            {preset === "custom" && (
              <div>
                <label htmlFor="sp-base-url" className="field-label">
                  Base URL <span className="text-slate-500">(isteğe bağlı)</span>
                </label>
                <input
                  id="sp-base-url"
                  type="url"
                  className="field-input font-mono text-xs"
                  placeholder="Örn: https://api.openai.com/v1"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  Sadece "Özel" seçildiğinde gerekli. Diğer sağlayıcılar için otomatik dolur.
                </p>
              </div>
            )}
            {preset !== "custom" && (
              <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                <CheckIcon className="h-3 w-3 shrink-0" />
                Base URL otomatik ayarlandı: <code className="font-mono bg-white/5 px-1 rounded">{PRESETS[preset].baseUrl}</code>
                <span className="text-slate-500">· Model:</span>
                <code className="font-mono bg-white/5 px-1 rounded">{PRESETS[preset].model}</code>
              </p>
            )}

            {preset === "custom" && (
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
                <p className="mt-1.5 text-xs text-slate-500">
                  Sadece "Özel" seçildiğinde gerekli. Diğer sağlayıcılar için varsayılan model otomatik kullanılır.
                </p>
              </div>
            )}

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

            {/* Model parametreleri */}
            <div className="space-y-4 rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
              <p className="eyebrow">Model parametreleri</p>
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="sp-temperature" className="field-label !mb-0">
                    Sıcaklık (temperature)
                  </label>
                  <span className="font-mono text-xs tabular-nums text-amber-200">
                    {temperature.toFixed(1)}
                  </span>
                </div>
                <input
                  id="sp-temperature"
                  type="range"
                  min={0}
                  max={2}
                  step={0.1}
                  value={temperature}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  disabled={busy}
                  className="mt-2 w-full accent-amber-400"
                  aria-valuetext={temperature.toFixed(1)}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  0 = tutarlı/odaklı, 1 = dengeli, 2 = çok yaratıcı (tüm modellerde destek dışı bırakılabilir).
                </p>
              </div>
              <div>
                <label htmlFor="sp-max-tokens" className="field-label">
                  Maks. cevap tokenı
                </label>
                <input
                  id="sp-max-tokens"
                  type="number"
                  min={1}
                  max={32000}
                  step={64}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Number(e.target.value))}
                  disabled={busy}
                  className="field-input font-mono text-xs tabular-nums"
                  autoComplete="off"
                />
              </div>
              <div>
                <label htmlFor="sp-system-prompt" className="field-label">
                  Sistem istemi
                </label>
                <textarea
                  id="sp-system-prompt"
                  rows={3}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  disabled={busy}
                  className="field-input resize-y text-xs leading-relaxed"
                  placeholder="Boş bırakırsan varsayılan Türkçe masaüstü ajanı istemi kullanılır."
                  spellCheck={false}
                />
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

          {/* Bot (Python sidecar) */}
          <section className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <p className="eyebrow">Bot (Python sidecar)</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              Bot; ekran yakalama, fare/klavye ve ileri masaüstü aksiyonları için
              çalışan Python sidecar'dır. Uygulama açılışında otomatik başlar;
              buradan elle de başlatıp durdurabilirsin.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    botRunning === null
                      ? "bg-slate-600"
                      : botRunning
                        ? "bg-emerald-400"
                        : "bg-red-400"
                  }`}
                />
                {botRunning === null
                  ? "Durum bilinmiyor"
                  : botRunning
                    ? "Bot çalışıyor"
                    : "Bot çalışmıyor"}
              </span>
              <button
                type="button"
                onClick={() => void handleBotStart()}
                disabled={botBusy || botRunning === true}
                className="btn-signal"
              >
                {botBusy ? <SpinnerIcon className="h-4 w-4" /> : <CheckIcon className="h-4 w-4" />}
                Botu Başlat
              </button>
              <button
                type="button"
                onClick={() => void handleBotStop()}
                disabled={botBusy || botRunning === false}
                className="btn-ghost"
              >
                {botBusy ? <SpinnerIcon className="h-4 w-4" /> : <XIcon className="h-4 w-4" />}
                Botu Durdur
              </button>
            </div>
            {botMsg && (
              <p role="status" className="mt-2.5 text-xs text-slate-300">
                {botMsg}
              </p>
            )}
          </section>

          {/* MCP (Model Context Protocol) */}
          <section className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="eyebrow">MCP (Model Context Protocol)</p>
              <button
                type="button"
                onClick={() => { setMcpOpen(!mcpOpen); loadMcp(); }}
                className="btn-ghost text-xs"
              >
                {mcpOpen ? "Kapat" : "Yönet"}
              </button>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-slate-400">
              MCP sunucuları, AI modeline dış araçlar (dosya sistemi, veritabanı, API vb.)
              sağlar. SkyDive'ın sohbet modunda MCP üzerinden araçlara erişebilmesi için
              buradan sunucuları ekleyip bağlayın.
            </p>
            <div className="mt-3 space-y-3">
              <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <p className="font-mono text-xs text-slate-300 mb-2">
                  Sunucular ({mcpServers.length})
                </p>
                {mcpServers.length === 0 ? (
                  <p className="text-xs text-slate-500">Henüz sunucu yok.</p>
                ) : (
                  <div className="space-y-1.5">
                    {mcpServers.map((s) => (
                      <div
                        key={s.name}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-2.5 py-1.5"
                      >
                        <div className="flex flex-col gap-0.5">
                          <span className="font-mono text-xs text-slate-200">{s.name}</span>
                          <span className="font-mono text-[10px] text-slate-500">
                            {s.command} {s.args.join(" ")}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              s.enabled ? "bg-emerald-400" : "bg-slate-600"
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => void handleMcpConnect(s.name)}
                            disabled={mcpBusy}
                            className="btn-ghost !px-2 !py-1 text-[10px]"
                          >
                            Bağlan
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMcpRemove(s.name)}
                            disabled={mcpBusy}
                            className="btn-ghost !px-2 !py-1 text-[10px] text-red-400 hover:text-red-300"
                          >
                            Sil
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                <p className="font-mono text-xs text-slate-300 mb-2">Yeni Sunucu Ekle</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newMcpName}
                    onChange={(e) => setNewMcpName(e.target.value)}
                    placeholder="İsim (ör. filesystem)"
                    className="field-input font-mono text-xs"
                    aria-label="MCP sunucu adı"
                  />
                  <input
                    type="text"
                    value={newMcpCommand}
                    onChange={(e) => setNewMcpCommand(e.target.value)}
                    placeholder="Komut (ör. npx)"
                    className="field-input font-mono text-xs"
                    aria-label="MCP komutu"
                  />
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newMcpArgs}
                    onChange={(e) => setNewMcpArgs(e.target.value)}
                    placeholder="Argümanlar (boşlukla ayrılmış, örn. -y @modelcontextprotocol/server-filesystem /home/ilkaycan)"
                    className="field-input min-w-0 flex-1 font-mono text-xs"
                    aria-label="MCP argümanları"
                  />
                  <button
                    type="button"
                    onClick={handleMcpAdd}
                    disabled={mcpBusy || !newMcpName.trim() || !newMcpCommand.trim()}
                    className="btn-signal text-xs px-3"
                  >
                    {mcpBusy ? "Ekleniyor…" : "Ekle"}
                  </button>
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-slate-500">
                  Örn: npx -y @modelcontextprotocol/server-filesystem /home/ilkaycan
                </p>
              </div>
            </div>
            {mcpMsg && (
              <p role="status" className="mt-2.5 text-xs text-slate-300">
                {mcpMsg}
              </p>
            )}
          </section>

          {/* Sistem Özeti */}
          <section className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <div className="flex items-center justify-between mb-3">
              <p className="eyebrow">Sistem Özeti</p>
              <button
                type="button"
                onClick={loadSummary}
                disabled={summaryBusy}
                className="btn-ghost text-xs"
              >
                {summaryBusy ? "Yenileniyor…" : "Yenile"}
              </button>
            </div>
            {sysSummary ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">CPU</p>
                  <p className="font-bold text-lg text-amber-200">{sysSummary.cpu_pct.toFixed(1)}%</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">RAM</p>
                  <p className="font-bold text-lg text-emerald-200">{sysSummary.ram_pct.toFixed(1)}% ({sysSummary.ram_used_gb.toFixed(1)} / {sysSummary.ram_total_gb.toFixed(1)} GB)</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Disk</p>
                  <p className="font-bold text-lg text-sky-200">{sysSummary.disk_pct.toFixed(1)}% boş ({sysSummary.disk_free_gb.toFixed(1)} / {sysSummary.disk_total_gb.toFixed(1)} GB)</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Uptime</p>
                  <p className="font-bold text-lg text-amber-200">
                    {Math.floor(sysSummary.uptime_seconds / 3600)}s {Math.floor((sysSummary.uptime_seconds % 3600) / 60)}dk
                  </p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Batarya</p>
                  <p className="font-bold text-lg text-emerald-200">{sysSummary.battery_pct?.toString() ?? "—"}%</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Ağ</p>
                  <p className="font-bold text-lg text-sky-200">{sysSummary.network_up ? "Bağlı" : "Kapalı"}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">IP</p>
                  <p className="font-bold text-lg text-amber-200 font-mono text-xs">{sysSummary.primary_ip ?? "—"}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">GPU</p>
                  <p className="font-bold text-lg text-amber-200">{sysSummary.gpu_temp_c?.toFixed(1) ?? "—"}°C</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Bot</p>
                  <p className="font-bold text-lg text-emerald-200">{sysSummary.bot_running ? "Çalışıyor" : "Kapalı"}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">MCP</p>
                  <p className="font-bold text-lg text-sky-200">{sysSummary.mcp_servers} sunucu, {sysSummary.mcp_connected} bağlı</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-mono text-[10px] text-slate-500">Versiyon</p>
                  <p className="font-bold text-lg text-amber-200 font-mono text-xs">{sysSummary.version}</p>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">Özet yüklenmedi.</p>
                <button type="button" onClick={loadSummary} disabled={summaryBusy} className="btn-signal text-xs">
                  {summaryBusy ? "Yükleniyor…" : "Yükle"}
                </button>
              </div>
            )}
          </section>

          {/* Dahili Tarayıcı */}
          <section className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <p className="eyebrow mb-3">Dahili Tarayıcı (basit)</p>
            <p className="mb-3 text-xs leading-relaxed text-slate-400">
              URL girip sistem tarayıcısında açabilirsin. Tam entegre WebView
              ilerleyen sürümlerde (WebView2/CEF) eklenecek.
            </p>
            <div className="flex gap-2">
              <input
                type="url"
                value={browserUrl}
                onChange={(e) => setBrowserUrl(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleBrowserGo()}
                placeholder="https://example.com"
                className="min-w-0 flex-1 field-input font-mono text-xs"
                aria-label="Açılacak URL"
              />
              <button
                type="button"
                onClick={handleBrowserGo}
                disabled={browserBusy || !browserUrl.trim()}
                className="btn-signal"
              >
                {browserBusy ? "Açılıyor…" : "Aç"}
              </button>
            </div>
            <p className="mt-2 font-mono text-[10px] text-slate-500">
              Not: Şimdilik xdg-open ile sistem varsayılan tarayıcısında açılır.
              İleride WebView tabanlı dahili sekme eklenecek.
            </p>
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
