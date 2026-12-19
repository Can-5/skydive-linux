import { useState, useEffect, useRef } from "react";
import {
  PermissionRequest,
  respondToPermission,
  onSidecarEvent,
} from "../lib/api";
import {
  ActivityIcon,
  AlertIcon,
  CheckIcon,
  ShieldIcon,
  SpinnerIcon,
  XIcon,
} from "./icons";

type StepStatus = "pending" | "active" | "completed" | "failed";

interface ActivityStep {
  id: string;
  title: string;
  status: StepStatus;
  output?: string;
}

function StepNode({ status }: { status: StepStatus }) {
  if (status === "completed") {
    return (
      <span className="z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/50">
        <CheckIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "active") {
    return (
      <span className="z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-signal ring-1 ring-amber-400/60">
        <SpinnerIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500/20 text-red-400 ring-1 ring-red-500/50">
        <XIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  return (
    <span className="z-10 h-6 w-6 shrink-0 rounded-full border border-white/15 bg-ink-850" />
  );
}

export default function LiveActivityPanel() {
  const [currentTask, setCurrentTask] = useState<string | null>(null);
  const [steps, setSteps] = useState<ActivityStep[]>([]);
  const [terminalOutput, setTerminalOutput] = useState<string[]>([]);
  const [permissionRequests, setPermissionRequests] = useState<PermissionRequest[]>([]);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const terminalEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ block: "end" });
  }, [terminalOutput]);

  useEffect(() => {
    let cancelled = false;
    const unlistens: Array<() => void> = [];

    const track = (p: Promise<() => void>) => {
      void p.then((u) => {
        if (cancelled) u();
        else unlistens.push(u);
      });
    };

    track(
      onSidecarEvent("terminal-output", (payload) => {
        const line = typeof payload === "string" ? payload : String(payload);
        setTerminalOutput((prev) => [...prev.slice(-199), line]);
      })
    );

    track(
      onSidecarEvent("task-step", (payload) => {
        const step = payload as Partial<ActivityStep> & { task?: string };
        if (!step || typeof step.id !== "string") return;
        const normalized: ActivityStep = {
          id: step.id,
          title: step.title ?? step.id,
          status: (["pending", "active", "completed", "failed"].includes(
            step.status as string
          )
            ? step.status
            : "pending") as StepStatus,
          output: step.output,
        };
        setSteps((prev) => {
          const idx = prev.findIndex((s) => s.id === normalized.id);
          if (idx === -1) return [...prev, normalized];
          const next = [...prev];
          next[idx] = normalized;
          return next;
        });
        if (normalized.status === "active") setCurrentTask(normalized.title);
        else if (step.task) setCurrentTask(step.task);
        if (normalized.status === "completed" || normalized.status === "failed") {
          setSteps((prev) =>
            prev.map((s) =>
              s.id !== normalized.id && s.status === "active"
                ? { ...s, status: "completed" as StepStatus }
                : s
            )
          );
        }
      })
    );

    track(
      onSidecarEvent("permission-request", (payload) => {
        const req = payload as PermissionRequest;
        if (req && typeof req.id === "string") {
          setPermissionRequests((prev) =>
            prev.some((r) => r.id === req.id) ? prev : [...prev, req]
          );
        }
      })
    );

    return () => {
      cancelled = true;
      unlistens.forEach((u) => u());
    };
  }, []);

  const respond = async (id: string, approved: boolean) => {
    if (respondingId) return;
    setRespondingId(id);
    try {
      await respondToPermission({ requestId: id, approved });
      setPermissionRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      console.error("İzin yanıtı gönderilemedi:", err);
    } finally {
      setRespondingId(null);
    }
  };

  const activeStep = steps.find((s) => s.status === "active");

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-900/50">
      {/* Header */}
      <div className="border-b border-white/[0.07] px-5 py-4">
        <div className="flex items-center justify-between">
          <h2 className="eyebrow flex items-center gap-2">
            <ActivityIcon className="h-4 w-4 text-signal" />
            Canlı Akış
          </h2>
          <span
            className={`flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider ${
              activeStep || currentTask ? "text-emerald-400" : "text-slate-600"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                activeStep || currentTask ? "animate-pulse-dot bg-emerald-400" : "bg-slate-600"
              }`}
            />
            {activeStep ? "Çalışıyor" : "Boşta"}
          </span>
        </div>
        {(activeStep || currentTask) && (
          <p className="animate-fade-up mt-2.5 truncate text-sm font-medium text-slate-200">
            {activeStep?.title ?? currentTask}
          </p>
        )}
      </div>

      {/* Scrollable sections */}
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {/* Permission requests — highest priority */}
        <section aria-label="İzin talepleri">
          <h3 className="eyebrow mb-3 flex items-center gap-2">
            <ShieldIcon className="h-3.5 w-3.5" />
            İzin Talepleri
            {permissionRequests.length > 0 && (
              <span className="rounded-full bg-amber-400/15 px-2 py-0.5 font-mono text-[10px] font-bold text-signal ring-1 ring-amber-400/40">
                {permissionRequests.length}
              </span>
            )}
          </h3>
          {permissionRequests.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/10 px-4 py-3 text-center text-xs text-slate-600">
              Bekleyen izin talebi yok
            </p>
          ) : (
            <div className="space-y-2.5">
              {permissionRequests.map((req) => (
                <div
                  key={req.id}
                  className="animate-fade-up rounded-xl border border-amber-400/35 bg-amber-400/[0.06] p-3.5"
                  role="alert"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <AlertIcon className="h-4 w-4 shrink-0 text-signal" />
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Seviye {String(req.level).replace("level", "")}
                    </span>
                    <span className="truncate text-sm font-medium text-slate-100">
                      {req.description}
                    </span>
                  </div>
                  <p className="mb-3 break-words rounded-lg bg-black/30 px-2.5 py-1.5 font-mono text-xs text-slate-300">
                    {req.action}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void respond(req.id, true)}
                      disabled={respondingId === req.id}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:opacity-50"
                    >
                      <CheckIcon className="h-4 w-4" />
                      Onayla
                    </button>
                    <button
                      type="button"
                      onClick={() => void respond(req.id, false)}
                      disabled={respondingId === req.id}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-300 transition hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50"
                    >
                      <XIcon className="h-4 w-4" />
                      Reddet
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Steps timeline */}
        <section aria-label="Görev adımları">
          <h3 className="eyebrow mb-3">Görev Adımları</h3>
          {steps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 px-4 py-6 text-center">
              <ActivityIcon className="mx-auto mb-2 h-5 w-5 text-slate-700" />
              <p className="text-xs font-medium text-slate-500">Henüz adım yok</p>
              <p className="mt-1 text-[11px] leading-4 text-slate-600">
                Ajan bir görev çalıştırdığında adımlar burada canlı görünür.
              </p>
            </div>
          ) : (
            <ol className="relative space-y-3.5">
              <span
                aria-hidden
                className="absolute bottom-3 left-[11px] top-3 w-px bg-white/10"
              />
              {steps.map((step) => (
                <li key={step.id} className="animate-fade-up relative flex gap-3">
                  <StepNode status={step.status} />
                  <div className="min-w-0 pt-0.5">
                    <p
                      className={`text-sm leading-5 ${
                        step.status === "pending"
                          ? "text-slate-500"
                          : step.status === "failed"
                            ? "text-red-300"
                            : "text-slate-200"
                      }`}
                    >
                      {step.title}
                    </p>
                    {step.output && (
                      <p className="mt-0.5 break-words font-mono text-[11px] leading-4 text-slate-500">
                        {step.output}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Terminal */}
        <section aria-label="Terminal çıktısı">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="eyebrow">Terminal Çıktısı</h3>
            {terminalOutput.length > 0 && (
              <button
                type="button"
                onClick={() => setTerminalOutput([])}
                className="font-mono text-[10px] uppercase tracking-wider text-slate-600 transition hover:text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
              >
                Temizle
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-black/50">
            <div className="flex items-center gap-1.5 border-b border-white/[0.06] bg-white/[0.02] px-3 py-2" aria-hidden>
              <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
              <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-slate-600">
                sidecar terminal
              </span>
            </div>
            <div className="h-44 overflow-y-auto px-3.5 py-3 font-mono text-xs leading-5 text-slate-300">
              {terminalOutput.length === 0 ? (
                <p className="text-slate-600">Terminal çıktısı yok — komut bekleniyor.</p>
              ) : (
                terminalOutput.map((line, i) => (
                  <div key={i} className="whitespace-pre-wrap break-words">
                    {line}
                  </div>
                ))
              )}
              <div ref={terminalEndRef} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
