import { useState, useEffect } from "react";
import ChatPanel from "./components/ChatPanel";
import LiveActivityPanel from "./components/LiveActivityPanel";
import { getPermissionLevel, onSidecarEvent } from "./lib/api";

function App() {
  const [permissionLevel, setPermissionLevel] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(true);
  const [sidecarConnected, setSidecarConnected] = useState(false);

  useEffect(() => {
    getPermissionLevel()
      .then((level) => setPermissionLevel(level))
      .finally(() => setLoading(false));

    const unlisten = onSidecarEvent("sidecar-connected", () => {
      setSidecarConnected(true);
    });
    unlisten.then((u) => u());
  }, []);

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-gray-900 text-white">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full bg-gray-950 text-gray-100 overflow-hidden flex flex-col">
      <header className="h-16 border-b border-gray-800 flex items-center justify-between px-6 bg-gray-900">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-bold text-lg">
            S
          </div>
          <h1 className="text-lg font-semibold">SkyDive Linux</h1>
          <span className={`px-2 py-1 rounded text-xs ${
            permissionLevel === 1 ? "bg-green-900/30 text-green-400" :
            permissionLevel === 2 ? "bg-yellow-900/30 text-yellow-400" :
            "bg-red-900/30 text-red-400"
          }`}>
            Seviye {permissionLevel}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className={`w-2 h-2 rounded-full ${
            sidecarConnected ? "bg-green-500" : "bg-gray-600"
          }`}></span>
          <span className="text-gray-400">
            {sidecarConnected ? "Sidecar bağlı" : "Sidecar bekleniyor"} · Fedora KDE Wayland · SELinux Enforcing
          </span>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        <ChatPanel />
        <LiveActivityPanel />
      </main>
    </div>
  );
}

export default App;
