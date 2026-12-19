import { useState, useEffect } from "react";
import ChatPanel from "./components/ChatPanel";
import LiveActivityPanel from "./components/LiveActivityPanel";
import SettingsPanel from "./components/SettingsPanel";
import { AlertIcon, CameraIcon, DiveMark, GearIcon, SpinnerIcon, XIcon } from "./components/icons";
import {
  getPermissionLevel,
  setPermissionLevel,
  captureScreen,
  onSidecarEvent,
  type PermissionLevel,
} from "./lib/api";

const APP_VERSION = "0.1.3";

const LEVEL_META: Record<
  PermissionLevel,
  { label: string; dot: string; active: string }
> = {
  1: {
    label: "Normal",
    dot: "bg-emerald-400",
    active: "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/50",
  },
  2: {
    label: "Gelişmiş",
    dot: "bg-amber-400",
    active: "bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/50",
  },
  3: {
    label: "Yönetici",
    dot: "bg-red-400",
    active: "bg-red-400/15 text-red-300 ring-1 ring-red-400/50",
  },
};

function App() {
  const [permissionLevel, setPermissionLevelState] = useState<PermissionLevel>(1);
  const [levelSaving, setLevelSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sidecarConnected, setSidecarConnected] = useState(false);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const unlistens: Array<() => void> = [];

    getPermissionLevel()
      .then((level) => {
        if (!cancelled) setPermissionLevelState(level);
      })
      .catch(() => {
        // Keep the default level 1 (e.g. running outside Tauri).
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const track = (p: Promise<() => void>) => {
      void p.then((u) => {
        if (cancelled) u();
        else unlistens.push(u);
      });
    };
    track(
      onSidecarEvent("sidecar-connected", () => {
        if (!cancelled) setSidecarConnected(true);
      })
    );
    track(
      onSidecarEvent("sidecar-disconnected", () => {
        if (!cancelled) setSidecarConnected(false);
      })
    );

    return () => {
      cancelled = true;
      unlistens.forEach((u) => u());
    };
  }, []);

  useEffect(() => {
    if (!screenshot) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setScreenshot(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screenshot]);

  const handleLevelChange = async (level: PermissionLevel) => {
    if (level === permissionLevel || levelSaving) return;
    setLevelSaving(true);
    try {
      const actual = await setPermissionLevel(level);
      setPermissionLevelState(actual);
    } catch (err) {
      console.error("İzin seviyesi değiştirilemedi:", err);
    } finally {
      setLevelSaving(false);
    }
  };

  const handleCapture = async () => {
    if (capturing) return;
    setCapturing(true);
    setCaptureError(null);
    try {
      const result = await captureScreen();
      if (result.imageBase64) {
        setScreenshot(`data:image/jpeg;base64,${result.imageBase64}`);
      } else {
        setCaptureError(
          "Ekran görüntüsü boş döndü — sidecar'ın bağlı olduğundan emin olun."
        );
      }
    } catch (err) {
      setCaptureError(
        err instanceof Error ? err.message : "Ekran görüntüsü alınamadı"
      );
    } finally {
      setCapturing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-ink-950">
        <div className="flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-400/10 text-signal">
          <DiveMark className="h-8 w-8" />
        </div>
        <p className="font-mono text-[11px] uppercase tracking-[0.3em] text-slate-500">
          SkyDive başlatılıyor
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-ink-950 font-sans text-slate-100">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] bg-ink-900 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signal text-ink-950 shadow-sm">
            <DiveMark className="h-6 w-6" />
          </div>
          <div className="min-w-0 leading-tight">
            <h1 className="truncate text-[15px] font-bold tracking-tight text-white">
              SkyDive Linux
            </h1>
            <p className="hidden font-mono text-[9px] uppercase tracking-[0.22em] text-slate-500 sm:block">
              Otonom masaüstü ajanı
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Permission level segmented control */}
          <div
            className="hidden items-center gap-0.5 rounded-lg border border-white/10 bg-ink-850 p-1 md:flex"
            role="group"
            aria-label="İzin seviyesi"
          >
            {([1, 2, 3] as PermissionLevel[]).map((level) => {
              const meta = LEVEL_META[level];
              const active = permissionLevel === level;
              return (
                <button
                  key={level}
                  type="button"
                  onClick={() => void handleLevelChange(level)}
                  disabled={levelSaving}
                  aria-pressed={active}
                  title={`Seviye ${level}: ${meta.label}`}
                  className={`seg-btn ${active ? meta.active : ""}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                  <span className="font-mono">{level}</span>
                  <span className="hidden lg:inline">{meta.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Ayarlar"
            title="Ayarlar — model bağlantısı"
            className="icon-btn"
          >
            <GearIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => void handleCapture()}
            disabled={capturing}
            className="btn-signal"
          >
            {capturing ? (
              <SpinnerIcon className="h-4 w-4" />
            ) : (
              <CameraIcon className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {capturing ? "Yakalanıyor…" : "Ekranı Yakala"}
            </span>
          </button>
        </div>
      </header>

      {/* Capture error */}
      {captureError && (
        <div
          role="alert"
          className="animate-fade-up flex shrink-0 items-center justify-between gap-3 border-b border-red-500/25 bg-red-500/[0.08] px-5 py-2.5"
        >
          <p className="flex min-w-0 items-center gap-2 text-sm text-red-300">
            <AlertIcon className="h-4 w-4 shrink-0" />
            <span className="truncate">{captureError}</span>
          </p>
          <button
            type="button"
            onClick={() => setCaptureError(null)}
            aria-label="Hata mesajını kapat"
            className="icon-btn !h-7 !w-7 shrink-0"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Workspace */}
      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="min-h-0 min-w-0 flex-1" aria-label="Ajan sohbeti">
          <ChatPanel />
        </section>
        <aside
          className="h-[38%] w-full shrink-0 border-t border-white/[0.07] lg:h-auto lg:w-[380px] lg:border-l lg:border-t-0"
          aria-label="Canlı etkinlik paneli"
        >
          <LiveActivityPanel />
        </aside>
      </main>

      {/* Status bar */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-white/[0.07] bg-ink-900 px-4 font-mono text-[10px] uppercase tracking-wider text-slate-500">
        <span className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              sidecarConnected ? "animate-pulse-dot bg-emerald-400" : "bg-slate-600"
            }`}
          />
          <span className={sidecarConnected ? "text-emerald-400" : ""}>
            {sidecarConnected ? "Sidecar bağlı" : "Sidecar bekleniyor"}
          </span>
        </span>
        <span className="hidden md:block">
          Fedora KDE · Wayland · SELinux Enforcing
        </span>
        <span>
          Seviye {permissionLevel} · v{APP_VERSION}
        </span>
      </footer>

      {/* Screenshot modal */}
      {screenshot && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Ekran görüntüsü önizlemesi"
          onClick={() => setScreenshot(null)}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.24em] text-slate-400">
              Ekran Yakalama
            </p>
            <button
              type="button"
              onClick={() => setScreenshot(null)}
              aria-label="Önizlemeyi kapat"
              className="icon-btn"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
            <img
              src={screenshot}
              alt="Yakalanan ekran görüntüsü"
              className="animate-modal-in max-h-full max-w-full rounded-xl border border-white/15 shadow-cockpit"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
          <p className="shrink-0 pb-4 text-center font-mono text-[10px] uppercase tracking-wider text-slate-600">
            Kapatmak için Esc veya dışarı tıkla
          </p>
        </div>
      )}

      {/* Settings modal */}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

export default App;
