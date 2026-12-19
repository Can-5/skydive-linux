import { useState, useEffect } from "react";
import {
  PermissionRequest,
  respondToPermission,
  onSidecarEvent,
} from "../lib/api";

interface ActivityStep {
  id: string;
  title: string;
  status: "pending" | "active" | "completed" | "failed";
  output?: string;
}

export default function LiveActivityPanel() {
  const [currentTask, _setCurrentTask] = useState<string | null>(null);
  const [steps, _setSteps] = useState<ActivityStep[]>([]);
  const [terminalOutput, _setTerminalOutput] = useState<string[]>([]);
  const [permissionRequests, setPermissionRequests] = useState<PermissionRequest[]>([]);

  useEffect(() => {
    // Subscribe to sidecar connection status.
    const unlistenConnected = onSidecarEvent("sidecar-connected", () => {
      console.log("Sidecar connected");
    });

    // Subscribe to terminal output events from the sidecar.
    const unlistenTerminal = onSidecarEvent("terminal-output", (payload) => {
      const line = typeof payload === "string" ? payload : String(payload);
      _setTerminalOutput((prev) => [...prev.slice(-100), line]);
    });

    // Subscribe to task step events from the sidecar.
    const unlistenStep = onSidecarEvent("task-step", (payload) => {
      const step = payload as { id: string; title: string; status: string; output?: string };
      _setSteps((prev) => [...prev, step as ActivityStep]);
    });

    // Subscribe to permission request events from the sidecar.
    const unlistenPerm = onSidecarEvent("permission-request", (payload) => {
      const req = payload as PermissionRequest;
      setPermissionRequests((prev) => [...prev, req]);
    });

    return () => {
      unlistenConnected.then((u) => u());
      unlistenTerminal.then((u) => u());
      unlistenStep.then((u) => u());
      unlistenPerm.then((u) => u());
    };
  }, []);

  const handleApprove = async (id: string) => {
    try {
      await respondToPermission({ requestId: id, approved: true });
      setPermissionRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      console.error("Approve failed:", err);
    }
  };

  const handleDeny = async (id: string) => {
    try {
      await respondToPermission({ requestId: id, approved: false });
      setPermissionRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      console.error("Deny failed:", err);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-gray-800">
        <h2 className="text-sm font-semibold text-gray-300 mb-2">Canlı Etkinlik</h2>
        {currentTask ? (
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
            <span className="text-sm text-gray-200">{currentTask}</span>
          </div>
        ) : (
          <span className="text-xs text-gray-500">Görev yok</span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <div>
          <h3 className="text-xs font-semibold text-gray-500 mb-2 uppercase">Adımlar</h3>
          {steps.length === 0 ? (
            <p className="text-xs text-gray-500">Adım yok</p>
          ) : (
            <ul className="space-y-2">
              {steps.map((step) => (
                <li
                  key={step.id}
                  className={`flex items-center gap-2 p-2 rounded bg-gray-800/50 ${
                    step.status === "completed"
                      ? "border-l-2 border-green-500"
                      : step.status === "active"
                      ? "border-l-2 border-blue-500"
                      : step.status === "failed"
                      ? "border-l-2 border-red-500"
                      : "border-l-2 border-gray-700"
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                    step.status === "completed"
                      ? "bg-green-500 text-white"
                      : step.status === "active"
                      ? "bg-blue-500 text-white"
                      : step.status === "failed"
                      ? "bg-red-500 text-white"
                      : "bg-gray-700 text-gray-300"
                  }`}>
                    {step.status === "completed" ? "✓" : step.status === "active" ? "●" : "○"}
                  </span>
                  <span className="text-sm">{step.title}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="text-xs font-semibold text-gray-500 mb-2 uppercase">Terminal</h3>
          <div className="h-48 overflow-y-auto bg-black p-3 rounded text-xs font-mono text-gray-300 space-y-1">
            {terminalOutput.length === 0 ? (
              <p className="text-gray-600 italic">Terminal çıkışı yok</p>
            ) : (
              terminalOutput.map((line, i) => (
                <div key={i}>{line}</div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-gray-800 bg-gray-900">
        <h3 className="text-xs font-semibold text-gray-500 mb-3 uppercase">İzin Talepleri</h3>
        {permissionRequests.length === 0 ? (
          <p className="text-xs text-gray-500">Bekleyen izin talebi yok</p>
        ) : (
          <div className="space-y-2">
            {permissionRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded bg-gray-800 border border-gray-700"
              >
                <div className="text-xs font-bold text-yellow-400 mb-1">
                  Seviye {String(req.level).replace("level", "")} — {req.description}
                </div>
                <div className="text-xs text-gray-300 mb-2">{req.action}</div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleApprove(req.id)}
                    className="px-3 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-500"
                  >
                    Onayla
                  </button>
                  <button
                    onClick={() => handleDeny(req.id)}
                    className="px-3 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-500"
                  >
                    Reddet
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
