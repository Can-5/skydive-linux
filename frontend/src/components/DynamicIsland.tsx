import { useEffect, useState } from "react";
import { getSystemStats, notify } from "../lib/api";

/**
 * Dynamic Island — SkyDive'nin masaüstünün üstünde sürekli görünen,
 * her zaman üstte kalan şeffaf pills overlay'i. Ayrı bir (always-on-top,
 * kenarsız, şeffaf) Tauri penceresinde çalışır; main.tsx ile #island hash
 * ile ayrıştırılır.
 */
export default function DynamicIsland() {
  const [stats, setStats] = useState({ cpu: 0, ram: 0 });
  const [time, setTime] = useState("");
  const [islandMsg, setIslandMsg] = useState("");
  const [notifyStatus, setNotifyStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const tick = () =>
    setTime(
      new Date().toLocaleTimeString("tr-TR", {
        hour: "2-digit",
        minute: "2-digit",
      })
    );

  useEffect(() => {
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let running = true;
    const loop = async () => {
      while (running) {
        try {
          const s = await getSystemStats();
          if (s) {
            setStats({ cpu: s.cpu_pct, ram: s.ram_pct });
          }
        } catch {
          // son değer korunur
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    loop();
    return () => {
      running = false;
    };
  }, []);

  const sendIslandMessage = async () => {
    if (!islandMsg.trim()) return;
    try {
      const res = await notify({ title: "Dynamic Island", body: islandMsg.trim() });
      if (res.success) {
        setNotifyStatus({ ok: true, msg: "Mesaj gönderildi" });
        setIslandMsg("");
      } else {
        setNotifyStatus({ ok: false, msg: res.error ?? "Gönderilemedi" });
      }
    } catch {
      setNotifyStatus({ ok: false, msg: "Bildirim hatası" });
    }
    setTimeout(() => setNotifyStatus(null), 3000);
  };

  return (
    <div className="flex h-full w-full items-center justify-center px-4 py-2">
      <div
        className="flex items-center gap-4 rounded-full border border-white/[0.14] bg-white/[0.09] backdrop-blur-xl backdrop-filter shadow-2xl px-4 py-1.5"
        role="status"
        aria-label="Dynamic Island sistem özeti"
      >
        <span className="font-mono text-sm text-slate-100">{time}</span>
        <span className="h-3.5 w-px bg-white/[0.25]"></span>
        <span className="text-[10px] font-mono text-slate-400">
          CPU {stats.cpu.toFixed(0)}%
        </span>
        <span className="text-[10px] font-mono text-slate-400">
          RAM {stats.ram.toFixed(0)}%
        </span>
      </div>

      {/* Mesaj gönderme */}
      {notifyStatus && (
        <div
          className="mt-2 flex items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5"
          role="status"
          aria-label="Bildirim durumu"
        >
          {notifyStatus.ok ? (
            <span className="text-[10px] text-emerald-400">{notifyStatus.msg}</span>
          ) : (
            <span className="text-[10px] text-red-400">{notifyStatus.msg}</span>
          )}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 w-full">
        <input
          type="text"
          placeholder="Mesaj yazıp gönder…"
          value={islandMsg}
          onChange={(e) => setIslandMsg(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendIslandMessage()}
          className="flex-1 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 font-mono text-xs text-white placeholder-white/40 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={sendIslandMessage}
          className="rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 font-mono text-xs text-white hover:bg-white/[0.1] focus:outline-none"
        >
          Gönder
        </button>
      </div>
    </div>
  );
}
