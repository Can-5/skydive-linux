import { useState, useEffect } from "react";
import ChatPanel from "./components/ChatPanel";
import LiveActivityPanel from "./components/LiveActivityPanel";
import {
  getPermissionLevel,
  setPermissionLevel,
  captureScreen,
  onSidecarEvent,
  type PermissionLevel,
} from "./lib/api";

const LEVEL_LABEL: Record<PermissionLevel, string> = {
  1: "Normal",
  2: "Gelişmiş",
  3: "Yönetici",
};

function App() {
  const [permissionLevel, setPermissionLevelState] = useState<PermissionLevel>(1);
  const [levelSaving, setLevelSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sidecarConnected, setSidecarConnected] = useState(false);
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;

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

    // NOTE: do NOT call the unlisten function immediately — it must stay
    // subscribed for the lifetime of the component.
    onSidecarEvent("sidecar-connected", () => {
      if (!cancelled) setSidecarConnected(true);
    }).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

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
      <div className="h-screen w-full flex items-center justify-center bg-gray-900 text-white">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-full bg-gray-950 text-gray-100 overflow-hidden flex flex-col">
      <header className="h-16 border-b border-gray-800 flex items-center justify-between px-6 bg-gray-900">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-bold text-lg">
            S
          </div>
          <h1 className="text-lg font-semibold">SkyDive Linux</h1>
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="İzin seviyesi"
          >
            {([1, 2, 3] as PermissionLevel[]).map((level) => (
              <button
                key={level}
                onClick={() => handleLevelChange(level)}
                disabled={levelSaving}
                title={`Seviye ${level}: ${LEVEL_LABEL[level]}`}
                aria-pressed={permissionLevel === level}
                className={`px-2 py-1 rounded text-xs transition ${
                  permissionLevel === level
                    ? level === 1
                      ? "bg-green-900/40 text-green-400 border border-green-700"
                      : level === 2
                        ? "bg-yellow-900/40 text-yellow-400 border border-yellow-700"
                        : "bg-red-900/40 text-red-400 border border-red-700"
                    : "text-gray-500 border border-transparent hover:text-gray-300"
                } disabled:opacity-50`}
              >
                Seviye {level} · {LEVEL_LABEL[level]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={handleCapture}
            disabled={capturing}
            className="px-3 py-1.5 rounded text-xs bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-50 transition"
          >
            {capturing ? "Yakalanıyor…" : "📷 Ekranı Yakala"}
          </button>
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${
              sidecarConnected ? "bg-green-500" : "bg-gray-600"
            }`}></span>
            <span className="text-gray-400">
              {sidecarConnected ? "Sidecar bağlı" : "Sidecar bekleniyor"} · Fedora KDE Wayland · SELinux Enforcing
            </span>
          </div>
        </div>
      </header>

      {captureError && (
        <div className="px-6 py-2 bg-red-950/60 border-b border-red-900 text-xs text-red-300 flex items-center justify-between">
          <span>{captureError}</span>
          <button onClick={() => setCaptureError(null)} className="text-red-400 hover:text-red-200">
            ✕
          </button>
        </div>
      )}

      <main className="flex-1 flex overflow-hidden">
        <ChatPanel />
        <LiveActivityPanel />
      </main>

      {screenshot && (
        <div
          className="absolute inset-0 bg-black/85 flex flex-col items-center justify-center p-8 z-50"
          onClick={() => setScreenshot(null)}
          role="dialog"
          aria-label="Ekran görüntüsü önizlemesi"
        >
          <img
            src={screenshot}
            alt="Yakalanan ekran görüntüsü"
            className="max-w-full max-h-[85vh] rounded-lg border border-gray-700 shadow-2xl"
          />
          <button
            onClick={() => setScreenshot(null)}
            className="mt-4 px-4 py-2 rounded bg-gray-800 text-sm text-gray-200 hover:bg-gray-700 border border-gray-600"
          >
            Kapat
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
