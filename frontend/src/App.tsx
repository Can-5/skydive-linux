import { useState, useEffect, useRef } from "react";
import ChatPanel from "./components/ChatPanel";
import LiveActivityPanel from "./components/LiveActivityPanel";
import SettingsPanel from "./components/SettingsPanel";
import FilesPanel from "./components/FilesPanel";
import PCControlPanel from "./components/PCControlPanel";
import PluginPanel from "./components/PluginPanel";
import {
  ActivityIcon,
  AlertIcon,
  CameraIcon,
  CheckIcon,
  DiveMark,
  FolderIcon,
  GearIcon,
  HelpIcon,
  PlugIcon,
  SpinnerIcon,
  TerminalIcon,
  XIcon,
} from "./components/icons";
import {
  getPermissionLevel,
  setPermissionLevel,
  captureScreen,
  onSidecarEvent,
  type PermissionLevel,
} from "./lib/api";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { PhysicalPosition } from "@tauri-apps/api/dpi";

const APP_VERSION = "0.5.0";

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
  const [captures, setCaptures] = useState<string[]>([]);
  const [filesOpen, setFilesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [pcControlOpen, setPcControlOpen] = useState(false);
  const [islandVisible, setIslandVisible] = useState(false);
  const [pluginOpen, setPluginOpen] = useState(false);
  const [toasts, setToasts] = useState<
    Array<{ id: string; message: string; kind: "info" | "error" }>
  >([]);
  const [insertRequest, setInsertRequest] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const [newChatNonce, setNewChatNonce] = useState(0);

  const notify = (message: string, kind: "info" | "error" = "info") => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t.slice(-3), { id, message, kind }]);
    setTimeout(
      () => setToasts((t) => t.filter((x) => x.id !== id)),
      4500
    );
  };

  const addCapture = (b64: string): string => {
    const src = `data:image/jpeg;base64,${b64}`;
    setCaptures((prev) => [src, ...prev].slice(0, 20));
    return src;
  };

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
        setScreenshot(addCapture(result.imageBase64));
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

  const toggleIsland = async () => {
    const win = await WebviewWindow.getByLabel("dynamic-island");
    if (!win) return;
    if (islandVisible) {
      await win.hide();
      setIslandVisible(false);
      return;
    }
    try {
      await positionIsland();
      await win.show();
      setIslandVisible(true);
    } catch (err) {
      console.error("Dynamic Island gösterilemedi:", err);
    }
  };

  const positionIsland = async () => {
    const win = await WebviewWindow.getByLabel("dynamic-island");
    if (!win) return;
    try {
      const sw = window.screen.width;
      const sh = window.screen.height;
      const x = Math.round((sw - 460) / 2);
      const y = Math.round(sh * 0.02);
      await win.setPosition(new PhysicalPosition(x, y));
    } catch {
      /* konumlandırma isteğe bağlıdır */
    }
  };

  const handleCaptureRef = useRef(handleCapture);
  handleCaptureRef.current = handleCapture;

  // Klavye kısayolları: Ctrl+K dosya gezgini, Ctrl+, ayarlar,
  // Ctrl+Alt+S ekran görüntüsü, Ctrl+Shift+N yeni sohbet, ? yardım.
  useEffect(() => {
    const isTyping = (t: EventTarget | null) =>
      t instanceof HTMLInputElement ||
      t instanceof HTMLTextAreaElement ||
      (t instanceof HTMLElement && t.isContentEditable);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setHelpOpen(false);
        setGuideOpen(false);
        setFilesOpen(false);
        setPcControlOpen(false);
        setPluginOpen(false);
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "k") {
        e.preventDefault();
        setFilesOpen(true);
      } else if (mod && e.altKey && k === "s") {
        e.preventDefault();
        void handleCaptureRef.current();
      } else if (mod && e.shiftKey && k === "n") {
        e.preventDefault();
        setNewChatNonce((n) => n + 1);
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (e.key === "?" && !isTyping(e.target)) {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const insertIntoComposer = (path: string) => {
    setInsertRequest({ text: path, nonce: Date.now() });
    setFilesOpen(false);
    notify("Yol komut satırına eklendi");
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("Komut kopyalandı");
    } catch {
      notify("Pano kullanılamıyor", "error");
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
            onClick={() => setFilesOpen(true)}
            aria-label="Dosya gezgini"
            title="Dosya gezgini (Ctrl+K)"
            className="icon-btn"
          >
            <FolderIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Klavye kısayolları"
            title="Klavye kısayolları (?)"
            className="icon-btn"
          >
            <HelpIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Ayarlar"
            title="Ayarlar (Ctrl+,)"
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

          <button
            type="button"
            onClick={() => setPcControlOpen(true)}
            aria-label="PC Kontrol"
            title="PC Kontrol (kapak/yeniden başlat/uyku/kilit, işlem, uygulama, dosya, fare/klavye)"
            className="icon-btn"
          >
            <ActivityIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => setPluginOpen(true)}
            aria-label="Eklenti Yönetimi"
            title="Eklenti Yönetimi (Rust .so + JS eklentilerini kur/yönet)"
            className="icon-btn"
          >
            <PlugIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={toggleIsland}
            aria-label="Dynamic Island"
            title={islandVisible ? "Dynamic Island'ı gizle" : "Dynamic Island'ı göster"}
            className="icon-btn"
          >
            <div className="h-5 w-5 rounded-full border border-white/[0.2] bg-white/[0.12] flex items-center justify-center">
              <span className="text-[10px] font-bold text-slate-200">DI</span>
            </div>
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
          <ChatPanel
            onCapture={addCapture}
            notify={notify}
            insertRequest={insertRequest}
            newChatNonce={newChatNonce}
          />
        </section>
        <aside
          className="h-[38%] w-full shrink-0 border-t border-white/[0.07] lg:h-auto lg:w-[380px] lg:border-l lg:border-t-0"
          aria-label="Canlı etkinlik paneli"
        >
          <LiveActivityPanel
            captures={captures}
            onSelectCapture={(src) => setScreenshot(src)}
            onOpenGuide={() => setGuideOpen(true)}
          />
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

      {/* Toasts */}
      <div
        className="pointer-events-none fixed bottom-12 right-4 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`animate-fade-up pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-cockpit ${
              t.kind === "error"
                ? "border-red-500/40 bg-ink-900 text-red-200"
                : "border-emerald-500/35 bg-ink-900 text-slate-200"
            }`}
          >
            {t.kind === "error" ? (
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <p className="min-w-0 flex-1 break-words text-sm leading-5">
              {t.message}
            </p>
            <button
              type="button"
              onClick={() =>
                setToasts((prev) => prev.filter((x) => x.id !== t.id))
              }
              aria-label="Bildirimi kapat"
              className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-white/10 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Yardım / kısayollar modalı */}
      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Klavye kısayolları"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="animate-modal-in w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-cockpit"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 items-center justify-between border-b border-white/[0.07] px-5">
              <p className="eyebrow flex items-center gap-2">
                <HelpIcon className="h-4 w-4 text-signal" />
                Klavye Kısayolları
              </p>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Yardımı kapat"
                className="icon-btn"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 px-5 py-4">
              {[
                ["Ctrl + K", "Dosya gezgini"],
                ["Ctrl + ,", "Ayarlar (model bağlantısı)"],
                ["Ctrl + Alt + S", "Ekran görüntüsü al"],
                ["Ctrl + Shift + N", "Yeni sohbet"],
                ["?", "Bu yardım"],
                ["Enter", "Komutu gönder"],
                ["Shift + Enter", "Satır atla"],
                ["Esc", "Paneli kapat"],
              ].map(([kbd, desc]) => (
                <div key={kbd} className="flex items-center justify-between gap-3">
                  <span className="text-sm text-slate-300">{desc}</span>
                  <kbd className="rounded-md border border-white/15 bg-white/[0.06] px-2 py-1 font-mono text-[11px] text-amber-100">
                    {kbd}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sidecar kurulum rehberi */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Sidecar kurulum rehberi"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="animate-modal-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-cockpit"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
              <p className="eyebrow flex items-center gap-2">
                <TerminalIcon className="h-4 w-4 text-signal" />
                Sidecar Kurulum Rehberi
              </p>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Rehberi kapat"
                className="icon-btn"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <p className="mb-4 text-sm leading-6 text-slate-300">
                Sohbet, Ayarlar'da bir model bağlıysa <strong className="text-white">sidecar olmadan</strong> çalışır.
                Masaüstü eylemleri (tıklama, terminal, ekran görüntüsü, sesli giriş)
                için Python sidecar'ın kurulu olması gerekir. Aşağıdaki komutlar
                <code className="mx-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.85em] text-amber-100">scripts/install-sidecar.sh</code>
                tarafından hazırlanır (venv: <code className="mx-1 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.85em] text-amber-100">~/.local/share/skydive-linux/venv</code>):
              </p>
              {[
                {
                  label: "1 · Proje klasörüne git",
                  cmd: 'cd ~/Belgeler/"Varsayılan Proje"/skydive-linux',
                },
                {
                  label: "2 · Sidecar kurulumunu çalıştır (bir kez)",
                  cmd: "bash scripts/install-sidecar.sh",
                },
                {
                  label: "3 · Kullanıcı servisi olarak başlat",
                  cmd: "systemctl --user enable --now skydive-sidecar",
                },
                {
                  label: "4 · Sağlık kontrolü",
                  cmd: "curl -s http://127.0.0.1:8765/health",
                },
              ].map((step) => (
                <div key={step.label} className="mb-3">
                  <p className="mb-1.5 text-xs font-medium text-slate-400">
                    {step.label}
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 font-mono text-[13px] text-slate-200">
                      {step.cmd}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText(step.cmd)}
                      className="btn-ghost shrink-0 !px-3 !py-2 text-xs"
                    >
                      Kopyala
                    </button>
                  </div>
                </div>
              ))}
              <p className="mt-2 text-xs leading-5 text-slate-500">
                Ekran görüntüsü için ayrıca <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-slate-300">grim</code> gerekir
                (Fedora: <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-slate-300">sudo dnf install grim</code>).
                Servisi durdurmak için: <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-slate-300">systemctl --user stop skydive-sidecar</code>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Dosya gezgini */}
      {filesOpen && (
        <FilesPanel
          onInsert={insertIntoComposer}
          onClose={() => setFilesOpen(false)}
        />
      )}

      {/* PC Kontrol */}
      {pcControlOpen && (
        <PCControlPanel onClose={() => setPcControlOpen(false)} />
      )}

      {/* Plugin Paneli */}
      {pluginOpen && (
        <PluginPanel onClose={() => setPluginOpen(false)} />
      )}

      {/* Settings modal */}
      {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

export default App;
