import { useState, useEffect, useRef } from "react";
import { sendMessage, type SendMessageResponse } from "../lib/api";

interface Message {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  timestamp: number;
}

export default function ChatPanel({ className }: { className?: string }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "1",
      role: "system",
      content: "SkyDive Linux aktif. Komutunuzu girin.",
      timestamp: Date.now(),
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: input,
      timestamp: Date.now(),
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setSending(true);

    try {
      const response: SendMessageResponse = await sendMessage(input);
      const agentMessage: Message = {
        id: crypto.randomUUID(),
        role: "agent",
        content: response.response,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, agentMessage]);

      // Log screen observation and planned actions to console for debugging.
      if (response.screen_observation) {
        console.log("Screen observation:", response.screen_observation);
      }
      if (response.actions && response.actions.length > 0) {
        console.log("Planned actions:", response.actions);
      }
    } catch (err) {
      const errorMessage: Message = {
        id: crypto.randomUUID(),
        role: "system",
        content: `Hata: ${err instanceof Error ? err.message : String(err)}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={`${className ?? ""} flex flex-col h-full bg-gray-950`}>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`max-w-[85%] p-3 rounded-lg ${
              msg.role === "user"
                ? "ml-auto bg-blue-600 text-white"
                : msg.role === "agent"
                ? "bg-gray-800 text-gray-100"
                : "ml-auto bg-gray-700 text-gray-300 text-xs italic"
            }`}
          >
            <div className="text-sm text-gray-400 mb-1">
              {msg.role === "user" ? "Siz" : msg.role === "agent" ? "Ajan" : "Sistem"}
            </div>
            <div>{msg.content}</div>
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSend} className="p-4 border-t border-gray-800 bg-gray-900">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Komut yazın (ör: Firefox'u aç)"
            className="flex-1 px-4 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white focus:outline-none focus:border-blue-500 disabled:opacity-50"
            disabled={sending}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="px-6 py-2 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-blue-500 transition"
          >
            {sending ? "Gönderiliyor..." : "Gönder"}
          </button>
        </div>
      </form>
    </div>
  );
}
