import { useState, useEffect, useRef } from "react";
import { sendMessage, type SendMessageResponse } from "../lib/api";
import { DiveMark, SendIcon } from "./icons";

interface Message {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  timestamp: number;
  actions?: string[];
}

const SUGGESTIONS = [
  "Firefox'u aç",
  "Masaüstünün ekran görüntüsünü al",
  "Sistem bilgilerini göster",
  "Açık terminal oturumlarını listele",
  "İndirilenler klasöründeki dosyaları göster",
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ChatPanel() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  const doSend = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;

    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", content: text, timestamp: Date.now() },
    ]);
    setInput("");
    setSending(true);

    try {
      const response: SendMessageResponse = await sendMessage(text);
      const actions = (response.actions ?? []).map((a) =>
        typeof a === "string" ? a : JSON.stringify(a)
      );
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "agent",
          content: response.response,
          timestamp: Date.now(),
          actions: actions.length > 0 ? actions : undefined,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "system",
          content: `Bağlantı hatası: ${err instanceof Error ? err.message : String(err)}`,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void doSend(input);
  };

  const pickSuggestion = (s: string) => {
    setInput(s);
    inputRef.current?.focus();
  };

  const isEmpty = messages.length === 0 && !sending;

  return (
    <div className="flex h-full min-h-0 flex-col bg-ink-950">
      {/* Message stream */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isEmpty ? (
          <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 text-center">
            <div className="animate-fade-up flex flex-col items-center">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/30 bg-amber-400/10 text-signal shadow-glow">
                <DiveMark className="h-9 w-9" />
              </div>
              <p className="eyebrow mb-2">SkyDive hazır</p>
              <h2 className="text-balance text-2xl font-bold tracking-tight text-white">
                Ne yapmamı istersin?
              </h2>
              <p className="mt-2 max-w-md text-pretty text-sm leading-6 text-slate-400">
                Bir komut yaz ya da aşağıdaki hazır komutlardan birini seç.
                Ajan önce ekranı gözlemleyip planını canlı panelde gösterir.
              </p>
            </div>
            <div
              className="animate-fade-up mt-7 flex max-w-xl flex-wrap justify-center gap-2"
              style={{ animationDelay: "90ms" }}
            >
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => pickSuggestion(s)}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-2 text-sm text-slate-300 transition hover:border-amber-400/50 hover:bg-amber-400/10 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl space-y-5 px-5 py-6">
            {messages.map((msg) => {
              if (msg.role === "system") {
                const isError = msg.content.startsWith("Bağlantı hatası");
                return (
                  <div key={msg.id} className="animate-fade-up flex justify-center">
                    <p
                      className={`rounded-full border px-3.5 py-1.5 font-mono text-xs ${
                        isError
                          ? "border-red-500/30 bg-red-500/10 text-red-300"
                          : "border-white/10 bg-white/[0.03] text-slate-400"
                      }`}
                    >
                      {msg.content}
                    </p>
                  </div>
                );
              }
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="animate-fade-up flex flex-col items-end">
                    <div className="max-w-[82%] rounded-2xl rounded-br-md border border-white/10 bg-ink-700 px-4 py-3 shadow-cockpit">
                      <p className="whitespace-pre-wrap break-words text-[15px] leading-6 text-slate-100">
                        {msg.content}
                      </p>
                    </div>
                    <span className="mt-1.5 pr-1 font-mono text-[10px] text-slate-600">
                      Sen · {formatTime(msg.timestamp)}
                    </span>
                  </div>
                );
              }
              return (
                <div key={msg.id} className="animate-fade-up flex gap-3">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/10 text-signal">
                    <DiveMark className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 max-w-[85%]">
                    <div className="rounded-2xl rounded-tl-md border border-white/[0.08] bg-ink-850 px-4 py-3">
                      <p className="whitespace-pre-wrap break-words text-[15px] leading-6 text-slate-200">
                        {msg.content}
                      </p>
                      {msg.actions && msg.actions.length > 0 && (
                        <ul className="mt-3 space-y-1 border-t border-white/[0.06] pt-3">
                          {msg.actions.map((a, i) => (
                            <li
                              key={i}
                              className="break-words font-mono text-xs text-slate-500"
                            >
                              <span className="mr-2 text-signal">›</span>
                              {a}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <span className="mt-1.5 block pl-1 font-mono text-[10px] text-slate-600">
                      Ajan · {formatTime(msg.timestamp)}
                    </span>
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="animate-fade-up flex gap-3" aria-live="polite">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/10 text-signal">
                  <DiveMark className="h-5 w-5" />
                </div>
                <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-white/[0.08] bg-ink-850 px-4 py-3.5">
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                  <span className="ml-2 text-sm text-slate-400">Ajan düşünüyor…</span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-white/[0.07] bg-ink-900/80 px-5 py-4">
        <form onSubmit={handleSubmit} className="mx-auto w-full max-w-3xl">
          <div className="rounded-2xl border border-white/10 bg-ink-850 transition focus-within:border-amber-400/50 focus-within:ring-2 focus-within:ring-amber-400/20">
            <label htmlFor="agent-input" className="sr-only">
              Ajan komutu
            </label>
            <textarea
              id="agent-input"
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void doSend(input);
                }
              }}
              rows={2}
              placeholder="Komut yaz… (ör. Firefox'u aç)"
              disabled={sending}
              className="w-full resize-none bg-transparent px-4 pb-1 pt-3 text-[15px] leading-6 text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-60"
            />
            <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
              <span className="hidden font-mono text-[10px] uppercase tracking-wider text-slate-600 sm:block">
                Enter ↵ gönder · Shift+Enter satır
              </span>
              <span className="sm:hidden" />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="btn-signal !px-4 !py-2"
              >
                {sending ? "Gönderiliyor" : "Gönder"}
                <SendIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
