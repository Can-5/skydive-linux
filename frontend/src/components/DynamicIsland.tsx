import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  getSystemStats,
  executeCommand,
  sendMessage,
  launchApp,
  installDnf,
  installFlatpak,
  openFile,
  systemPower,
  transcribeAudio,
} from "../lib/api";
import { MicIcon, SendIcon } from "./icons";

/**
 * Dynamic Island (sıfırdan) — ekranın üst-ortasında sabit, tıklanınca
 * genişleyen mesaj/konuşma paneli. Pencere Rust tarafında (lib.rs)
 * always-on-top + üst-orta konumla açılır; burası sadece içeriğidir.
 */
export default function DynamicIsland() {
  const [cpu, setCpu] = useState(0);
  const [ram, setRam] = useState(0);
  const [time, setTime] = useState("--:--");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const tick = () =>
      setTime(new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      while (alive) {
        try {
          const s = await getSystemStats();
          if (s && alive) {
            setCpu(s.cpu_pct);
            setRam(s.ram_pct);
          }
        } catch {
          /* son değer kalır */
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const focusInput = async () => {
    try {
      await getCurrentWindow().setFocus();
    } catch {
      /* tıklama yine de input'a odaklanır */
    }
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const run = async (raw: string) => {
    const cmd = await executeCommand({ text: raw });
    if (cmd.action !== "unknown" && cmd.confidence > 0.5) {
      const p = cmd.params as Record<string, string>;
      if (cmd.action === "launch_app") await launchApp(p.app);
      else if (cmd.action === "install_dnf") await installDnf(p.package);
      else if (cmd.action === "install_flatpak") await installFlatpak(p.package);
      else if (cmd.action === "open_file") await openFile(p.path);
      else if (cmd.action === "system_power")
        await systemPower({ action: p.action as "shutdown" | "reboot" | "sleep" | "lock" });
      return cmd.message;
    }
    const res = await sendMessage(raw);
    return res.response;
  };

  const send = async (override?: string) => {
    const value = (override ?? text).trim();
    if (!value || busy) return;
    setBusy(true);
    setReply("SkyDive düşünüyor…");
    try {
      setReply((await run(value)).slice(0, 300));
      setText("");
    } catch (e) {
      setReply(e instanceof Error ? e.message : "Gönderilemedi");
    } finally {
      setBusy(false);
      void focusInput();
    }
  };

  const toggleMic = async () => {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    setOpen(true);
    void focusInput();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find(
        (t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)
      );
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        setRecording(false);
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mime ?? "audio/webm" });
        if (!blob.size) return;
        setReply("Ses dinleniyor…");
        try {
          const b64 = await new Promise<string>((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
            r.onerror = () => reject(new Error("Ses okunamadı"));
            r.readAsDataURL(blob);
          });
          const heard = await transcribeAudio(b64, blob.type || "audio/webm");
          if (heard.trim()) void send(heard);
          else setReply("Bir şey duyulmadı");
        } catch (e) {
          setReply(e instanceof Error ? `Tanınmadı: ${e.message}` : "Tanınmadı");
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
      setReply("Dinliyorum… durdurmak için mikrofona tekrar basın");
    } catch {
      setReply("Mikrofon açılamadı");
    }
  };

  return (
    <div className="flex w-full flex-col items-center justify-start gap-2 px-3 pt-2">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          void focusInput();
        }}
        aria-label="SkyDive Dynamic Island"
        className="flex items-center gap-3 rounded-full border border-white/[0.16] bg-black/60 px-4 py-1.5 shadow-2xl backdrop-blur-xl"
      >
        <span className="font-mono text-sm text-white">{time}</span>
        <span className="h-3.5 w-px bg-white/25" />
        <span className="font-mono text-[10px] text-slate-300">CPU %{cpu.toFixed(0)}</span>
        <span className="font-mono text-[10px] text-slate-300">RAM %{ram.toFixed(0)}</span>
        {!open && <span className="font-mono text-[10px] text-amber-300">mesaj için tıkla</span>}
      </button>

      {open && (
        <div className="w-full rounded-2xl border border-white/[0.16] bg-black/65 px-3 py-2 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void send()}
              placeholder="SkyDive'a yaz… (ör. firefox aç)"
              disabled={busy}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.15] bg-white/[0.07] px-2.5 py-1.5 font-mono text-xs text-white placeholder-white/40 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void toggleMic()}
              aria-label={recording ? "Durdur" : "Konuş"}
              className={`shrink-0 rounded-lg border px-2.5 py-1.5 ${
                recording
                  ? "border-red-500 bg-red-500/25 text-red-200"
                  : "border-white/[0.15] bg-white/[0.07] text-white hover:bg-white/[0.12]"
              }`}
            >
              <MicIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy || !text.trim()}
              aria-label="Gönder"
              className="shrink-0 rounded-lg border border-amber-500/50 bg-amber-500/20 px-2.5 py-1.5 text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
            >
              <SendIcon className="h-4 w-4" />
            </button>
          </div>
          {reply && (
            <p role="status" className="mt-1.5 text-[11px] leading-4 text-slate-200">
              {reply}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
