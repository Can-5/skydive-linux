import { useState } from "react";
import {
  systemPower,
  processList,
  processKill,
  launchApp,
  openFile,
  openVideo,
  inputMouseMove,
  inputMouseClick,
  inputKeyboardType,
  inputKeyboardPress,
  installDnf,
  installFlatpak,
  installRpm,
  cloneGithub,
  type InstallResult,
} from "../lib/api";
import {
  ActivityIcon,
  PackageIcon,
  PowerIcon,
  PowerOffIcon,
  RestartIcon,
  MonitorIcon,
  KeyboardIcon,
  MouseIcon,
  PlayIcon,
  FileIcon,
  VideoIcon,
  AlertIcon,
  CheckIcon,
  XIcon,
} from "./icons";

type PowerKind = "shutdown" | "reboot" | "sleep" | "lock";

const POWER_LABELS: Record<PowerKind, { label: string; hint: string; icon: React.FC<{ className?: string }>; color: string }> = {
  shutdown: {
    label: "Kapat",
    hint: "Bilgisayarı kapat",
    icon: PowerOffIcon,
    color: "text-red-400",
  },
  reboot: {
    label: "Yeniden Başlat",
    hint: "Sistemi yeniden başlat",
    icon: RestartIcon,
    color: "text-amber-400",
  },
  sleep: {
    label: "Uyku",
    hint: "Sistemi uyku moduna al",
    icon: PowerIcon,
    color: "text-blue-400",
  },
  lock: {
    label: "Ekranı Kilitle",
    hint: "Oturumu kilitle",
    icon: MonitorIcon,
    color: "text-emerald-400",
  },
};

export default function PCControlPanel({ onClose }: { onClose: () => void }) {
  const [pendingPower, setPendingPower] = useState<PowerKind | null>(null);
  const [confirmingPower, setConfirmingPower] = useState(false);
  const [processes, setProcesses] = useState<Array<{ pid: number; name: string; cpu_pct: number; mem_pct: number }>>([]);
  const [loadingProcs, setLoadingProcs] = useState(false);
  const [procError, setProcError] = useState("");
  const [appInput, setAppInput] = useState("");
  const [fileInput, setFileInput] = useState("");
  const [videoInput, setVideoInput] = useState("");
  const [mouseX, setMouseX] = useState("");
  const [mouseY, setMouseY] = useState("");
  const [keyText, setKeyText] = useState("");
  const [keyPress, setKeyPress] = useState("");
  const [lastResult, setLastResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [resultExpires, setResultExpires] = useState(0);

  /* Paket yükleme state'i */
  const [dnfInput, setDnfInput] = useState("");
  const [flatpakInput, setFlatpakInput] = useState("");
  const [rpmInput, setRpmInput] = useState("");
  const [githubInput, setGithubInput] = useState("");
  const [installLoading, setInstallLoading] = useState(false);

  const showResult = (ok: boolean, message: string) => {
    setLastResult({ ok, message });
    const now = Date.now();
    setResultExpires(now + 4000);
    setTimeout(() => {
      if (resultExpires === now + 4000) setLastResult(null);
    }, 4200);
  };

  const handlePower = async (kind: PowerKind) => {
    setPendingPower(kind);
    setConfirmingPower(true);
  };

  const cancelPower = () => {
    setPendingPower(null);
    setConfirmingPower(false);
  };

  const executePower = async (kind: PowerKind) => {
    try {
      const res = await systemPower({ action: kind });
      cancelPower();
      if (res.success) {
        showResult(true, `${POWER_LABELS[kind].label} komutu gönderildi`);
      } else {
        showResult(false, res.error ?? `${kind} başarısız`);
      }
    } catch (err) {
      cancelPower();
      showResult(false, err instanceof Error ? err.message : `${kind} hatası`);
    }
  };

  const loadProcesses = async () => {
    setLoadingProcs(true);
    setProcError("");
    try {
      const data = await processList();
      setProcesses(data);
    } catch (err) {
      setProcError(err instanceof Error ? err.message : "İşlem listesi alınamadı");
    } finally {
      setLoadingProcs(false);
    }
  };

  const killProcess = async (pid: number) => {
    try {
      const res = await processKill({ pid, signal: "TERM" });
      if (res.success) {
        showResult(true, `İşlem ${pid} sonlandırıldı`);
        loadProcesses();
      } else {
        showResult(false, res.error ?? `İşlem ${pid} sonlandırılamadı`);
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : `İşlem ${pid} hatası`);
    }
  };

  const handleLaunchApp = async () => {
    if (!appInput.trim()) return;
    try {
      const res = await launchApp(appInput.trim());
      if (res.success) {
        showResult(true, `Uygulama başlatıldı: ${appInput}`);
        setAppInput("");
      } else {
        showResult(false, res.error ?? "Uygulama başlatılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Uygulama hatası");
    }
  };

  const handleOpenFile = async () => {
    if (!fileInput.trim()) return;
    try {
      const res = await openFile(fileInput.trim());
      if (res.success) {
        showResult(true, `Dosya açıldı: ${fileInput}`);
        setFileInput("");
      } else {
        showResult(false, res.error ?? "Dosya açılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Dosya hatası");
    }
  };

  const handleOpenVideo = async () => {
    if (!videoInput.trim()) return;
    try {
      const res = await openVideo(videoInput.trim());
      if (res.success) {
        showResult(true, `Video açıldı: ${videoInput}`);
        setVideoInput("");
      } else {
        showResult(false, res.error ?? "Video açılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Video hatası");
    }
  };

  const handleMouseMove = async () => {
    const x = parseInt(mouseX, 10);
    const y = parseInt(mouseY, 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      showResult(false, "Geçerli X/Y koordinatları girin");
      return;
    }
    try {
      const res = await inputMouseMove(x, y);
      if (res.success) {
        showResult(true, `Fare hareket ettirildi: (${x}, ${y})`);
      } else {
        showResult(false, res.error ?? "Fare hareketi başarısız");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Fare hareketi hatası");
    }
  };

  const handleMouseClick = async () => {
    const x = parseInt(mouseX, 10);
    const y = parseInt(mouseY, 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      showResult(false, "Geçerli X/Y koordinatları girin");
      return;
    }
    try {
      const res = await inputMouseClick(x, y, "left");
      if (res.success) {
        showResult(true, `Fare tıklandı: (${x}, ${y})`);
      } else {
        showResult(false, res.error ?? "Fare tıklaması başarısız");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Fare tıklama hatası");
    }
  };

  const handleKeyboardType = async () => {
    if (!keyText.trim()) return;
    try {
      const res = await inputKeyboardType(keyText);
      if (res.success) {
        showResult(true, "Yazı gönderildi");
        setKeyText("");
      } else {
        showResult(false, res.error ?? "Yazı gönderilemedi");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Yazı hatası");
    }
  };

  const handleKeyboardPress = async () => {
    if (!keyPress.trim()) return;
    try {
      const res = await inputKeyboardPress(keyPress);
      if (res.success) {
        showResult(true, `Tuş basıldı: ${keyPress}`);
        setKeyPress("");
      } else {
        showResult(false, res.error ?? "Tuş basılamadı");
      }
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : "Tuş hatası");
    }
  };

  /* Paket yükleme yardımcıısı (tek bildirim alanını kullanır) */
  const runInstall = async (
    label: string,
    fn: () => Promise<InstallResult>,
    clearInput: () => void
  ) => {
    setInstallLoading(true);
    try {
      const res = await fn();
      const msg = res.ok
        ? `Yüklendi${res.target ? ": " + res.target : ""}${
            res.detail ? " — " + res.detail : ""
          }`
        : res.error ?? `${label} başarısız`;
      showResult(res.ok, msg);
      if (res.ok) clearInput();
    } catch (err) {
      showResult(false, err instanceof Error ? err.message : `${label} hatası`);
    } finally {
      setInstallLoading(false);
    }
  };

  const handleInstallDnf = () =>
    runInstall(
      "DNF",
      () => installDnf(dnfInput.trim()),
      () => setDnfInput("")
    );

  const handleInstallFlatpak = () =>
    runInstall(
      "Flatpak",
      () => installFlatpak(flatpakInput.trim()),
      () => setFlatpakInput("")
    );

  const handleInstallRpm = () =>
    runInstall("RPM", () => installRpm(rpmInput.trim()), () => setRpmInput(""));

  const handleCloneGithub = () =>
    runInstall(
      "GitHub",
      () => cloneGithub(githubInput.trim()),
      () => setGithubInput("")
    );

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-ink-950/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="PC Kontrol"
      onClick={onClose}
    >
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
        <p className="eyebrow flex items-center gap-2">
          <PowerIcon className="h-4 w-4 text-signal" />
          PC Kontrol
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="PC Kontrol panelini kapat"
          className="icon-btn"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-4">
        {/* Sonuç bildirimi */}
        {lastResult && Date.now() < resultExpires && (
          <div
            role="status"
            className={`animate-fade-up flex items-center gap-2.5 rounded-xl border px-3.5 py-3 shadow-cockpit ${
              lastResult.ok
                ? "border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-200"
                : "border-red-500/40 bg-red-500/[0.08] text-red-200"
            }`}
          >
            {lastResult.ok ? (
              <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <p className="min-w-0 flex-1 text-sm leading-5">{lastResult.message}</p>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              aria-label="Bildirimi kapat"
              className="shrink-0 rounded-md p-1 text-slate-500 hover:bg-white/10"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Sistem Gücü */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PowerIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Sistem Gücü</h3>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(POWER_LABELS).map(([kind, meta]) => {
              const k = kind as PowerKind;
              const isPending = pendingPower === k;
              const isConfirming = confirmingPower && pendingPower === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => (isConfirming ? executePower(k) : handlePower(k))}
                  disabled={isPending || confirmingPower}
                  className={`flex flex-col items-center gap-2 rounded-lg border px-3 py-3 font-mono text-xs transition ${
                    isConfirming
                      ? "bg-amber-400/10 border-amber-400 text-amber-300"
                      : isPending
                        ? "bg-white/10 border-white/20 text-slate-400"
                        : `border-white/[0.07] hover:border-white/20 hover:text-white ${meta.color}`
                  }`}
                >
                  <meta.icon className={`h-5 w-5 ${isPending ? "opacity-50" : ""}`} />
                  <span>{meta.label}</span>
                  <span className="text-[10px] opacity-70">{meta.hint}</span>
                </button>
              );
            })}
          </div>
          {confirmingPower && pendingPower && (
            <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-400/50 bg-amber-400/[0.08] px-3 py-2">
              <AlertIcon className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="text-xs text-amber-300">
                {POWER_LABELS[pendingPower].label} onaylandı. Tekrar tıklayarak uygula.
              </span>
              <button
                type="button"
                onClick={cancelPower}
                className="ml-auto shrink-0 rounded-md p-1 text-amber-500 hover:bg-amber-400/10"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* İşlem Listesi */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ActivityIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Çalışan İşlemler</h3>
            </div>
            <button
              type="button"
              onClick={loadProcesses}
              disabled={loadingProcs}
              className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10"
            >
              {loadingProcs ? "Yükleniyor…" : "Yenile"}
            </button>
          </div>
          {procError && (
            <p className="mb-2 text-xs text-red-400">{procError}</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-white/10 text-slate-500">
                  <th className="pb-1.5 font-medium">PID</th>
                  <th className="pb-1.5 font-medium">İsim</th>
                  <th className="pb-1.5 font-medium text-right">CPU %</th>
                  <th className="pb-1.5 font-medium text-right">Bellek %</th>
                  <th className="pb-1.5 font-medium text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {processes.slice(0, 15).map((p) => (
                  <tr key={p.pid} className="hover:bg-white/[0.02]">
                    <td className="py-1 font-mono text-slate-400">{p.pid}</td>
                    <td className="py-1 truncate max-w-[120px] text-slate-200">{p.name}</td>
                    <td className="py-1 font-mono text-right text-slate-300">{p.cpu_pct.toFixed(1)}</td>
                    <td className="py-1 font-mono text-right text-slate-300">{p.mem_pct.toFixed(1)}</td>
                    <td className="py-1 text-right">
                      <button
                        type="button"
                        onClick={() => void killProcess(p.pid)}
                        className="text-xs text-red-400 hover:text-red-300 underline underline-offset-2"
                        title={`İşlem ${p.pid} sonlandır`}
                      >
                        Sonlandır
                      </button>
                    </td>
                  </tr>
                ))}
                {processes.length === 0 && !loadingProcs && (
                  <tr>
                    <td colSpan={5} className="py-3 text-center text-slate-500 text-xs">
                      İşlem yok (listeyi yenileyin)
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Uygulama Başlat */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PlayIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">Uygulama Başlat</h3>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Uygulama adı (ör. firefox, terminal)"
              value={appInput}
              onChange={(e) => setAppInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLaunchApp()}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleLaunchApp}
              className="btn-signal text-xs px-3"
            >
              Başlat
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            gtk-launch ile desktop dosyası veya doğrudan komut çalıştırır.
          </p>
        </section>

        {/* Dosya / Video Aç */}
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
            <div className="mb-3 flex items-center gap-2">
              <FileIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Dosya Aç</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/home/ilkaycan/belge.pdf"
                value={fileInput}
                onChange={(e) => setFileInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOpenFile()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button type="button" onClick={handleOpenFile} className="btn-signal text-xs px-3">
                Aç
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
            <div className="mb-3 flex items-center gap-2">
              <VideoIcon className="h-4 w-4 text-signal shrink-0" />
              <h3 className="font-bold text-sm tracking-tight text-white">Video Aç</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/home/ilkaycan/video.mp4"
                value={videoInput}
                onChange={(e) => setVideoInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOpenVideo()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button type="button" onClick={handleOpenVideo} className="btn-signal text-xs px-3">
                Aç
              </button>
            </div>
          </div>
        </section>

        {/* Paket / Uygulama Yükle */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <PackageIcon className="h-4 w-4 text-signal shrink-0" />
            <h3 className="font-bold text-sm tracking-tight text-white">
              Paket / Uygulama Yükle
            </h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Gerçek kurum için uygun yetki seviyesi gerekir (DNF/RPM =
            level 3/sudo, Flatpak = level 2). Sidecar dry-run iken sadece
            simüle eder.
          </p>
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Paket adı (ör. firefox)"
                value={dnfInput}
                onChange={(e) => setDnfInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallDnf()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallDnf}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "DNF Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Paket kimliği (ör. org.mozilla.firefox)"
                value={flatpakInput}
                onChange={(e) => setFlatpakInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallFlatpak()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallFlatpak}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "Flatpak Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="/yol/to/paket.rpm"
                value={rpmInput}
                onChange={(e) => setRpmInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleInstallRpm()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleInstallRpm}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "RPM Kur"}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="https://github.com/kullanici/depo"
                value={githubInput}
                onChange={(e) => setGithubInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleCloneGithub()}
                className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCloneGithub}
                disabled={installLoading}
                className="btn-signal text-xs px-3"
              >
                {installLoading ? "Yükleniyor…" : "Klonla"}
              </button>
            </div>
          </div>
        </section>

        {/* Fare ve Klavye */}
        <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex items-center gap-1">
              <MouseIcon className="h-3.5 w-3.5 text-signal shrink-0" />
              <KeyboardIcon className="h-3.5 w-3.5 text-signal shrink-0" />
            </div>
            <h3 className="font-bold text-sm tracking-tight text-white">Girdi (Fare/Klavye)</h3>
          </div>
          <p className="mb-3 text-xs text-slate-500">
            ydotool gerekli: <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-100">sudo dnf install ydotool</code> ve ydotoold çalışmalı
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="X"
                  value={mouseX}
                  onChange={(e) => setMouseX(e.target.value)}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Y"
                  value={mouseY}
                  onChange={(e) => setMouseY(e.target.value)}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-sm text-slate-200 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleMouseMove}
                  className="flex-1 btn-ghost text-xs py-2 hover:bg-white/10"
                >
                  Fareyi Taşı
                </button>
                <button
                  type="button"
                  onClick={handleMouseClick}
                  className="flex-1 btn-ghost text-xs py-2 hover:bg-white/10"
                >
                  Tıkla
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Yazılacak metin"
                  value={keyText}
                  onChange={(e) => setKeyText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleKeyboardType()}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleKeyboardType}
                  className="btn-signal text-xs px-3"
                >
                  Yaz
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Tuş (ör. enter, esc)"
                  value={keyPress}
                  onChange={(e) => setKeyPress(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleKeyboardPress()}
                  className="flex-1 rounded-lg border border-white/[0.1] bg-ink-850 px-3 py-2 font-mono text-sm text-slate-200 placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleKeyboardPress}
                  className="btn-signal text-xs px-3"
                >
                  Bas
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}


