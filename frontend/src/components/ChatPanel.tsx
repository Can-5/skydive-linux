import { useEffect, useRef, useState } from "react";
import {
  appleCalendar,
  appleContacts,
  captureScreen,
  chatWith,
  DEFAULT_BASE_URL,
  getModelSettings,
  saveModelSettings,
  testModelConnection,
  type AppleCalendarEvent,
  type AppleContact,
  type AppleConfig,
  executeCommand,
  installDnf,
  installFlatpak,
  launchApp,
  onModelToken,
  openFile,
  sendMessage,
  systemPower,
  transcribeAudio,
  type ExecuteCommandResponse,
  type SendMessageResponse,
} from "../lib/api";
import {
  CalendarIcon,
  CheckIcon,
  ContactsIcon,
  CopyIcon,
  DiveMark,
  DownloadIcon,
  MicIcon,
  PlusIcon,
  RefreshIcon,
  SendIcon,
  TrashIcon,
  XIcon,
  ZapIcon,
} from "./icons";
import Markdown from "./Markdown";

interface Message {
  id: string;
  role: "user" | "agent" | "system";
  content: string;
  timestamp: number;
  actions?: string[];
  streaming?: boolean;
}

interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
}

export interface ChatPanelProps {
  /** Ekran görüntüsü alındığında (galeri için) çağrılır. */
  onCapture?: (imageBase64: string) => void;
  /** App'teki toast sistemine bildirir. */
  notify?: (message: string) => void;
  /** Dosya gezgininden yol ekleme isteği (nonce değişince uygulanır). */
  insertRequest?: { text: string; nonce: number } | null;
  /** Ctrl+Shift+N sonrası App bu sayacı artırır; yeni sohbet açılır. */
  newChatNonce?: number;
}

const LS_KEY = "skydive.conversations.v1";

/** Grup sohbeti üyesi: bir model/sağlayıcı. Anahtar yalnızca bu cihazda saklanır. */
interface GroupMember {
  id: string;
  name: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const GROUP_LS_KEY = "skydive.groupMembers.v1";

function loadGroupMembers(): GroupMember[] {
  try {
    const raw = localStorage.getItem(GROUP_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GroupMember[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const SUGGESTIONS = [
  "Firefox'u aç",
  "Spotify'ı yükle",
  "Masaüstünün ekran görüntüsünü al",
  "Sistem bilgilerini göster",
  "Açık terminal oturumlarını listele",
  "İndirilenler klasöründeki dosyaları göster",
  "Bilgisayarı kapat",
  "Ekranı kilitle",
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function freshConversation(): Conversation {
  return {
    id: crypto.randomUUID(),
    title: "Yeni sohbet",
    messages: [],
    createdAt: Date.now(),
  };
}

function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Conversation[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c) => c && typeof c.id === "string" && Array.isArray(c.messages)
    );
  } catch {
    return [];
  }
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < buf.length; i += CH) {
    bin += String.fromCharCode(...buf.subarray(i, i + CH));
  }
  return btoa(bin);
}

export default function ChatPanel({
  onCapture,
  notify,
  insertRequest,
  newChatNonce,
}: ChatPanelProps) {
  const [store, setStore] = useState(() => {
    const loaded = loadConversations();
    const convs = loaded.length > 0 ? loaded : [freshConversation()];
    return { convs, activeId: convs[0].id };
  });
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  // Grup sohbeti (AI grubu): açıkken mesaj her üyeye sırayla gider.
  const [groupOn, setGroupOn] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [members, setMembers] = useState<GroupMember[]>(() => loadGroupMembers());
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberModel, setNewMemberModel] = useState("");
  const [newMemberBase, setNewMemberBase] = useState("");
  const [newMemberKey, setNewMemberKey] = useState("");

  // Sohbet sırasında model değiştirme
  const [chatModel, setChatModel] = useState("");
  const [chatBaseUrl, setChatBaseUrl] = useState("");
  const [modelOptions, setModelOptions] = useState<string[]>([]);
  const [modelBusy, setModelBusy] = useState(false);

  // Apple Takvim ve Rehber (iCloud CalDAV/CardDAV)
  const [appleConfig, setAppleConfig] = useState<AppleConfig | null>(null);
  const [newAppleId, setNewAppleId] = useState("");
  const [newAppPassword, setNewAppPassword] = useState("");
  const [appleEvents, setAppleEvents] = useState<AppleCalendarEvent[]>([]);
  const [appleContactsList, setAppleContactsList] = useState<AppleContact[]>([]);
  const [appleLoading, setAppleLoading] = useState(false);
  const [appleError, setAppleError] = useState<string | null>(null);

  const loadAppleCalendar = async () => {
    if (!appleConfig) return;
    setAppleLoading(true);
    try {
      const res = await appleCalendar(appleConfig);
      if (res.error) setAppleError(res.error);
      else setAppleEvents(res.events);
    } catch (err) {
      setAppleError(err instanceof Error ? err.message : "Takvim hatası");
    } finally {
      setAppleLoading(false);
    }
  };

  const loadAppleContacts = async () => {
    if (!appleConfig) return;
    setAppleLoading(true);
    try {
      const res = await appleContacts(appleConfig);
      if (res.error) setAppleError(res.error);
      else setAppleContactsList(res.contacts);
    } catch (err) {
      setAppleError(err instanceof Error ? err.message : "Rehber hatası");
    } finally {
      setAppleLoading(false);
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const s = await getModelSettings();
        if (!alive) return;
        setChatModel(s.model);
        setChatBaseUrl(s.base_url);
        const t = await testModelConnection({ baseUrl: s.base_url });
        if (alive && t.ok && t.models.length > 0) setModelOptions(t.models);
      } catch {
        /* model listesi alınamazsa mevcut modelle devam */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const handleChatModelChange = async (model: string) => {
    if (!model || model === chatModel) return;
    setChatModel(model);
    setModelBusy(true);
    try {
      // apiKey verilmezse kayıtlı anahtar korunur (backend None davranışı)
      await saveModelSettings({ baseUrl: chatBaseUrl, model });
      notify?.(`Model değiştirildi: ${model}`);
    } catch (err) {
      notify?.(`Model kaydedilemedi: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setModelBusy(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(GROUP_LS_KEY, JSON.stringify(members));
    } catch {
      /* üye listesi bellekte yaşamaya devam eder */
    }
  }, [members]);

  const addMember = () => {
    const model = newMemberModel.trim();
    if (!model) return;
    const member: GroupMember = {
      id: crypto.randomUUID(),
      name: newMemberName.trim() || model,
      baseUrl: newMemberBase.trim() || DEFAULT_BASE_URL,
      model,
      apiKey: newMemberKey.trim(),
    };
    setMembers((ms) => [...ms, member]);
    setNewMemberName("");
    setNewMemberModel("");
    setNewMemberBase("");
    setNewMemberKey("");
  };

  const removeMember = (id: string) =>
    setMembers((ms) => ms.filter((m) => m.id !== id));

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const storeRef = useRef(store);
  const sendingRef = useRef(false);
  const streamingIdRef = useRef<string | null>(null);
  const streamedRef = useRef("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef("audio/webm");

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(store.convs));
    } catch {
      /* kota doluysa sohbet yine de bellekte yaşar */
    }
  }, [store.convs]);

  const active =
    store.convs.find((c) => c.id === store.activeId) ?? store.convs[0];
  const messages: Message[] = active?.messages ?? [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  const patchMessages = (
    fn: (msgs: Message[]) => Message[],
    convId?: string
  ) => {
    const id = convId ?? storeRef.current.activeId;
    setStore((s) => ({
      ...s,
      convs: s.convs.map((c) => {
        if (c.id !== id) return c;
        const next = fn(c.messages);
        let title = c.title;
        if (title === "Yeni sohbet") {
          const firstUser = next.find((m) => m.role === "user");
          if (firstUser) title = firstUser.content.slice(0, 42);
        }
        return { ...c, messages: next, title };
      }),
    }));
  };

  // Streaming token'ları: model-token olayları aktif yer tutucuyu besler.
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    onModelToken((token) => {
      const id = streamingIdRef.current;
      if (!id) return;
      streamedRef.current += token;
      patchMessages((msgs) =>
        msgs.map((m) => (m.id === id ? { ...m, content: m.content + token } : m))
      );
    })
      .then((u) => {
        if (alive) unlisten = u;
        else u();
      })
      .catch(() => {
        /* tarayıcı önizlemesinde Tauri yok — sessiz geç */
      });
    return () => {
      alive = false;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const newConversation = () => {
    const c = freshConversation();
    setStore((s) => ({ convs: [c, ...s.convs], activeId: c.id }));
    setInput("");
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  useEffect(() => {
    if (newChatNonce && newChatNonce > 0) newConversation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newChatNonce]);

  useEffect(() => {
    if (!insertRequest) return;
    setInput((prev) =>
      prev.trim() ? `${prev.trim()} ${insertRequest.text}` : insertRequest.text
    );
    inputRef.current?.focus();
  }, [insertRequest]);

  const deleteConversation = (id: string) => {
    setStore((s) => {
      const convs = s.convs.filter((c) => c.id !== id);
      const next = convs.length > 0 ? convs : [freshConversation()];
      return {
        convs,
        activeId: s.activeId === id ? next[0].id : s.activeId,
      };
    });
  };

  const send = async (raw: string, opts?: { addUser?: boolean }) => {
    const text = raw.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    const convId = storeRef.current.activeId;

    if (opts?.addUser !== false) {
      patchMessages(
        (ms) => [
          ...ms,
          { id: crypto.randomUUID(), role: "user", content: text, timestamp: Date.now() },
        ],
        convId
      );
    }
    setInput("");
    streamedRef.current = "";

    // --- Komut algılama (doğal dil → doğrudan eylem, agent'e gitmeden) ---
    try {
      const cmd = await executeCommand({ text });
      if (cmd.action !== "unknown" && cmd.confidence > 0.5) {
        const result = await handleCommand(cmd);
        patchMessages(
          (ms) => [
            ...ms,
            {
              id: crypto.randomUUID(),
              role: "system",
              content: result,
              timestamp: Date.now(),
            },
          ],
          convId
        );
        sendingRef.current = false;
        setSending(false);
        inputRef.current?.focus();
        return;
      }
    } catch {
      /* Komut ayrıştırıcı hatası → normal akışa devam et */
    }

    // --- Grup sohbeti: mesajı her üyeye sırayla gönder, cevapları alt alta ekle ---
    if (groupOn && members.length > 0) {
      try {
        for (const member of members) {
          try {
            const reply = await chatWith({
              baseUrl: member.baseUrl || DEFAULT_BASE_URL,
              model: member.model,
              apiKey: member.apiKey || undefined,
              message: text,
            });
            patchMessages(
              (ms) => [
                ...ms,
                {
                  id: crypto.randomUUID(),
                  role: "agent",
                  content: `**${member.name}** · \`${member.model}\`\n\n${reply || "—"}`,
                  timestamp: Date.now(),
                },
              ],
              convId
            );
          } catch (err) {
            patchMessages(
              (ms) => [
                ...ms,
                {
                  id: crypto.randomUUID(),
                  role: "system",
                  content: `Bağlantı hatası — ${member.name} (${member.model}): ${
                    err instanceof Error ? err.message : String(err)
                  }`,
                  timestamp: Date.now(),
                },
              ],
              convId
            );
          }
        }
      } finally {
        sendingRef.current = false;
        setSending(false);
        inputRef.current?.focus();
      }
      return;
    }

    const placeholderId = crypto.randomUUID();
    streamingIdRef.current = placeholderId;
    patchMessages(
      (ms) => [
        ...ms,
        {
          id: placeholderId,
          role: "agent",
          content: "",
          timestamp: Date.now(),
          streaming: true,
        },
      ],
      convId
    );

    try {
      const response: SendMessageResponse = await sendMessage(text);
      const actions = (response.actions ?? []).map((a) =>
        typeof a === "string" ? a : JSON.stringify(a)
      );
      patchMessages(
        (ms) =>
          ms.map((m) =>
            m.id === placeholderId
              ? {
                  ...m,
                  content:
                    streamedRef.current || response.response || "—",
                  streaming: false,
                  actions: actions.length > 0 ? actions : undefined,
                }
              : m
          ),
        convId
      );
    } catch (err) {
      patchMessages((ms) => ms.filter((m) => m.id !== placeholderId), convId);
      patchMessages(
        (ms) => [
          ...ms,
          {
            id: crypto.randomUUID(),
            role: "system",
            content: `Bağlantı hatası: ${err instanceof Error ? err.message : String(err)}`,
            timestamp: Date.now(),
          },
        ],
        convId
      );
    } finally {
      streamingIdRef.current = null;
      sendingRef.current = false;
      setSending(false);
      inputRef.current?.focus();
    }
  };

  // --- Doğal dil komutunu yürütür (konuşma veya yazışmadan gelen) ---
  const handleCommand = async (cmd: ExecuteCommandResponse): Promise<string> => {
    try {
      switch (cmd.action) {
        case "launch_app": {
          const res = await launchApp(String(cmd.params.app));
          return res.success ? cmd.message : `Hata: ${res.error ?? "bilinmiyor"}`;
        }
        case "install_dnf": {
          const res = await installDnf(String(cmd.params.package));
          return res.ok
            ? cmd.message
            : `Hata: ${res.error ?? "kurulum başarısız"}`;
        }
        case "install_flatpak": {
          const res = await installFlatpak(String(cmd.params.package));
          return res.ok
            ? cmd.message
            : `Hata: ${res.error ?? "kurulum başarısız"}`;
        }
        case "system_power": {
          const action = String(cmd.params.action) as
            | "shutdown"
            | "reboot"
            | "sleep"
            | "lock";
          const res = await systemPower({ action });
          return res.success ? cmd.message : `Hata: ${res.error ?? "işlem başarısız"}`;
        }
        case "open_file": {
          const res = await openFile(String(cmd.params.path));
          return res.success ? cmd.message : `Hata: ${res.error ?? "dosya açılamadı"}`;
        }
        default:
          return cmd.message;
      }
    } catch (err) {
      return `Komut çalıştırılamadı: ${err instanceof Error ? err.message : String(err)}`;
    }
  };

  const doSend = (raw: string) => void send(raw);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSend(input);
  };

  const copyMessage = async (msg: Message) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      notify?.("Mesaj kopyalandı");
      setTimeout(() => setCopiedId((c) => (c === msg.id ? null : c)), 1600);
    } catch {
      notify?.("Pano kullanılamıyor");
    }
  };

  const regenerate = (msgId: string) => {
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const prevUser = [...messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === "user");
    if (!prevUser) {
      notify?.("Yeniden üretilecek kullanıcı mesajı bulunamadı");
      return;
    }
    patchMessages((ms) => ms.filter((m) => m.id !== msgId));
    void send(prevUser.content, { addUser: false });
  };

  const exportMessage = (msg: Message) => {
    const name = `skydive-cevap-${new Date(msg.timestamp)
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}.md`;
    downloadText(name, msg.content);
    notify?.("Cevap .md olarak indirildi");
  };

  const exportConversation = () => {
    if (messages.length === 0) return;
    const text = messages
      .map(
        (m) =>
          `## ${m.role === "user" ? "Sen" : m.role === "agent" ? "Ajan" : "Sistem"}\n\n${m.content}`
      )
      .join("\n\n");
    downloadText(
      `skydive-sohbet-${new Date().toISOString().slice(0, 10)}.md`,
      text
    );
    notify?.("Sohbet .md olarak indirildi");
  };

  const quickCapture = async () => {
    try {
      const r = await captureScreen();
      if (r.imageBase64) {
        onCapture?.(r.imageBase64);
        notify?.("Ekran görüntüsü alındı");
      } else {
        notify?.("Ekran görüntüsü boş döndü");
      }
    } catch (err) {
      notify?.(
        `Ekran görüntüsü alınamadı: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  // --- Sesli giriş ---
  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const finishRecording = async (mime: string) => {
    setRecording(false);
    stopTracks();
    const blob = new Blob(chunksRef.current, { type: mime || mimeRef.current });
    chunksRef.current = [];
    if (blob.size === 0) {
      setVoiceError("Ses kaydedilemedi (boş kayıt).");
      return;
    }
    try {
      const b64 = await blobToBase64(blob);
      const text = await transcribeAudio(b64, mime || mimeRef.current);
      if (text.trim()) {
        // Sesli komut algıla: doğrudan çalıştır, değilse input'a yaz.
        try {
          const cmd = await executeCommand({ text });
          if (cmd.action !== "unknown" && cmd.confidence > 0.5) {
            const result = await handleCommand(cmd);
            patchMessages(
              (ms) => [
                ...ms,
                {
                  id: crypto.randomUUID(),
                  role: "system",
                  content: result,
                  timestamp: Date.now(),
                },
              ],
              storeRef.current.activeId
            );
            inputRef.current?.focus();
            return;
          }
        } catch {
          /* komut ayrıştırıcı hatası → input'a yaz */
        }
        setInput((prev) =>
          prev.trim() ? `${prev.trim()} ${text.trim()}` : text.trim()
        );
        inputRef.current?.focus();
      } else {
        setVoiceError("Ses tanınamadı (boş metin döndü).");
      }
    } catch (err) {
      setVoiceError(
        `Ses tanıma hatası: ${err instanceof Error ? err.message : String(err)} (sidecar kurulu mu? scripts/install-sidecar.sh)`
      );
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    setVoiceError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/ogg",
        "audio/mp4",
      ];
      const mime =
        candidates.find(
          (t) =>
            typeof MediaRecorder !== "undefined" &&
            MediaRecorder.isTypeSupported(t)
        ) ?? "";
      mimeRef.current = mime || "audio/webm";
      const rec =
        mime && typeof MediaRecorder !== "undefined"
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => void finishRecording(rec.mimeType);
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      stopTracks();
      setVoiceError("Mikrofon erişimi reddedildi veya kullanılamıyor.");
    }
  };

  useEffect(
    () => () => {
      try {
        recorderRef.current?.stop();
      } catch {
        /* zaten durmuş olabilir */
      }
      stopTracks();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const pickSuggestion = (s: string) => {
    setInput(s);
    inputRef.current?.focus();
  };

  const isEmpty = messages.length === 0 && !sending;

  const agentActionBtn =
    "flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70";

  return (
    <div className="flex h-full min-h-0 bg-ink-950">
      {/* Konuşma listesi */}
      <aside className="hidden w-52 shrink-0 flex-col border-r border-white/[0.07] bg-ink-900/60 md:flex">
        <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-3">
          <button
            type="button"
            onClick={newConversation}
            className="btn-ghost flex-1 !px-3 !py-2 text-xs"
          >
            <PlusIcon className="h-4 w-4" />
            Yeni sohbet
          </button>
          <button
            type="button"
            onClick={exportConversation}
            disabled={messages.length === 0}
            aria-label="Sohbeti dışa aktar"
            title="Sohbeti .md olarak dışa aktar"
            className="icon-btn disabled:opacity-40"
          >
            <DownloadIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {store.convs.map((c) => (
            <div
              key={c.id}
              className={`group mb-1 flex items-center gap-1 rounded-xl px-2.5 py-2 transition ${
                c.id === store.activeId
                  ? "border border-amber-400/30 bg-amber-400/10"
                  : "border border-transparent hover:bg-white/[0.04]"
              }`}
            >
              <button
                type="button"
                onClick={() => setStore((s) => ({ ...s, activeId: c.id }))}
                className="min-w-0 flex-1 text-left focus-visible:outline-none"
                title={c.title}
              >
                <span className="block truncate text-[13px] text-slate-200">
                  {c.title}
                </span>
                <span className="mt-0.5 block font-mono text-[10px] text-slate-600">
                  {c.messages.length} mesaj ·{" "}
                  {new Date(c.createdAt).toLocaleDateString("tr-TR")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => deleteConversation(c.id)}
                aria-label="Sohbeti sil"
                title="Sohbeti sil"
                className="shrink-0 rounded-md p-1.5 text-slate-600 opacity-0 transition hover:bg-red-500/10 hover:text-red-300 focus-visible:opacity-100 focus-visible:outline-none group-hover:opacity-100"
              >
                <TrashIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <p className="border-t border-white/[0.07] px-3 py-2.5 font-mono text-[10px] leading-4 text-slate-600">
          Ctrl+Shift+N yeni sohbet
        </p>
      </aside>

      {/* Ana sütun */}
      <div className="flex min-w-0 flex-1 flex-col">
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
                        className={`max-w-[90%] rounded-full border px-3.5 py-1.5 text-center font-mono text-xs ${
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
                    <div className="min-w-0 max-w-[85%] flex-1">
                      <div className="rounded-2xl rounded-tl-md border border-white/[0.08] bg-ink-850 px-4 py-3">
                        {msg.content ? (
                          <Markdown text={msg.content} />
                        ) : (
                          <div className="flex items-center gap-2 py-1" aria-live="polite">
                            <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                            <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                            <span className="typing-dot h-1.5 w-1.5 rounded-full bg-signal" />
                            <span className="ml-1 text-sm text-slate-400">
                              Ajan yazıyor…
                            </span>
                          </div>
                        )}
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
                      <div className="mt-1.5 flex items-center gap-1 pl-1">
                        <span className="font-mono text-[10px] text-slate-600">
                          Ajan · {formatTime(msg.timestamp)}
                        </span>
                        {msg.content && !msg.streaming && (
                          <>
                            <button
                              type="button"
                              onClick={() => void copyMessage(msg)}
                              className={agentActionBtn}
                              aria-label="Cevabı kopyala"
                            >
                              {copiedId === msg.id ? (
                                <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                              ) : (
                                <CopyIcon className="h-3.5 w-3.5" />
                              )}
                              {copiedId === msg.id ? "Kopyalandı" : "Kopyala"}
                            </button>
                            <button
                              type="button"
                              onClick={() => regenerate(msg.id)}
                              disabled={sending}
                              className={`${agentActionBtn} disabled:opacity-40`}
                              aria-label="Cevabı yeniden üret"
                            >
                              <RefreshIcon className="h-3.5 w-3.5" />
                              Yeniden üret
                            </button>
                            <button
                              type="button"
                              onClick={() => exportMessage(msg)}
                              className={agentActionBtn}
                              aria-label="Cevabı .md olarak indir"
                            >
                              <DownloadIcon className="h-3.5 w-3.5" />
                              .md indir
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
              {/* Apple Takvim ve Rehber — konuşma sırasında görünür */}
              {appleConfig && (
                <section className="rounded-xl border border-white/[0.07] bg-ink-900 p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CalendarIcon className="h-4 w-4 text-signal shrink-0" />
                      <ContactsIcon className="h-4 w-4 text-pink-400 shrink-0" />
                      <h3 className="font-bold text-sm tracking-tight text-white">Apple Takvim &amp; Rehber</h3>
                    </div>
                    {appleLoading ? (
                      <span className="text-[10px] text-slate-500">Yükleniyor…</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { void loadAppleCalendar(); void loadAppleContacts(); }}
                        className="btn-ghost text-[11px] px-2 py-1 hover:bg-white/10"
                      >
                        Yenile
                      </button>
                    )}
                  </div>
                  {appleError && (
                    <p className="mb-2 text-[11px] text-red-400">{appleError}</p>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <h4 className="text-[11px] font-medium text-slate-400 mb-1.5 uppercase">Yaklaşan Etkinlikler</h4>
                      {appleEvents.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Henüz etkinlik yok.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {appleEvents.slice(0, 8).map((e) => (
                            <li key={e.id} className="rounded-lg border border-white/[0.07] bg-ink-850 p-2">
                              <div className="text-xs font-medium text-amber-300">{e.title}</div>
                              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                                {e.start} · {e.location || ""}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div>
                      <h4 className="text-[11px] font-medium text-slate-400 mb-1.5 uppercase">Rehber</h4>
                      {appleContactsList.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Henüz kişi yok.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {appleContactsList.slice(0, 8).map((c) => (
                            <li key={c.id} className="rounded-lg border border-white/[0.07] bg-ink-850 p-2">
                              <div className="text-xs font-medium text-pink-300">
                                {c.firstName} {c.lastName}
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                                {c.emails[0] || ""} {c.phones[0] || ""}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  {!appleConfig && (
                    <div className="mt-3 space-y-2">
                      <input
                        type="text"
                        placeholder="Apple ID (ör. isim@icloud.com)"
                        value={newAppleId}
                        onChange={(e) => setNewAppleId(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                      />
                      <input
                        type="password"
                        placeholder="Uygulama özel şifresi"
                        value={newAppPassword}
                        onChange={(e) => setNewAppPassword(e.target.value)}
                        className="w-full rounded-lg border border-white/[0.1] bg-ink-850 px-2.5 py-2 font-mono text-xs text-slate-200 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newAppleId.trim() || !newAppPassword.trim()) return;
                          setAppleConfig({
                            appleId: newAppleId.trim(),
                            appPassword: newAppPassword.trim(),
                            service: "calendar",
                          });
                          setNewAppleId("");
                          setNewAppPassword("");
                          void loadAppleCalendar();
                          void loadAppleContacts();
                        }}
                        className="btn-signal text-xs px-3 py-1.5 w-full"
                      >
                        Kaydet ve Yükle
                      </button>
                      <p className="text-[10px] text-slate-500">
                        Uygulama özel şifresi: appleid.apple.com → Güvenlik → Uygulama şifreleri
                      </p>
                    </div>
                  )}
                  {appleConfig && (
                    <p className="mt-2 text-[10px] text-slate-500">
                      Yapılandırıldı: {appleConfig.appleId} · Değiştirmek için sayfayı yenileyin.
                    </p>
                  )}
                </section>
              )}

            </div>
          )}
        </div>

        {/* Hızlı eylemler + Composer */}
        <div className="border-t border-white/[0.07] bg-ink-900/80 px-5 pb-4 pt-3">
          <div className="mx-auto w-full max-w-3xl">
            <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-slate-600">
                <ZapIcon className="h-3.5 w-3.5 text-signal" />
                Hızlı eylem
              </span>
              <button
                type="button"
                onClick={() => void quickCapture()}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300 transition hover:border-amber-400/50 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
              >
                📷 Ekran görüntüsü al
              </button>
              <label className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-600">
                Model
                <select
                  value={chatModel}
                  onChange={(e) => void handleChatModelChange(e.target.value)}
                  disabled={modelBusy || sending}
                  title={modelOptions.length ? `${modelOptions.length} model arasından seç` : chatModel}
                  className="max-w-[240px] rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 font-mono text-xs normal-case tracking-normal text-amber-200 transition hover:border-amber-400/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 disabled:opacity-50"
                >
                  {chatModel && !modelOptions.includes(chatModel) && (
                    <option value={chatModel}>{chatModel}</option>
                  )}
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {modelOptions.length === 0 && chatModel === "" && (
                    <option value="">Model yükleniyor…</option>
                  )}
                </select>
              </label>
              <button
                type="button"
                onClick={() => {
                  setGroupOpen((o) => !o);
                  if (!groupOn) setGroupOn(true);
                }}
                aria-pressed={groupOn}
                title="Aynı mesajı birden çok model/sağlayıcıya gönder"
                className={`rounded-full border px-3 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                  groupOn
                    ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                    : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-amber-400/50 hover:bg-amber-400/10 hover:text-amber-200"
                }`}
              >
                👥 Grup sohbeti{groupOn ? ` (${members.length} üye)` : ""}
              </button>
              {[
                "Sistem bilgilerini göster",
                "Açık terminal oturumlarını listele",
                "İndirilenler klasöründeki en son dosyaları göster",
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => doSend(q)}
                  disabled={sending}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300 transition hover:border-amber-400/50 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 disabled:opacity-40"
                >
                  {q}
                </button>
              ))}
            </div>

            {voiceError && (
              <p
                role="alert"
                className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                {voiceError}
              </p>
            )}
            {recording && (
              <p className="mb-2 flex items-center gap-2 font-mono text-[11px] text-red-300">
                <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                Kaydediliyor… durdurmak için mikrofona tekrar tıkla
              </p>
            )}

            {groupOpen && (
              <div className="mb-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.04] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-amber-200">
                    Grup sohbeti {groupOn ? "açık" : "kapalı"} — mesajın{" "}
                    {members.length} üyeye sırayla gönderilir.
                  </p>
                  <button
                    type="button"
                    onClick={() => setGroupOn((v) => !v)}
                    className="btn-ghost !px-2.5 !py-1 text-[11px]"
                  >
                    {groupOn ? "Kapat" : "Aç"}
                  </button>
                </div>
                {members.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {members.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-200"
                        title={`${m.baseUrl}`}
                      >
                        {m.name} · {m.model}
                        <button
                          type="button"
                          onClick={() => removeMember(m.id)}
                          aria-label={`${m.name} üyesini kaldır`}
                          className="text-slate-500 hover:text-red-300"
                        >
                          <XIcon className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    value={newMemberName}
                    onChange={(e) => setNewMemberName(e.target.value)}
                    placeholder="Üye adı (ör. GPT)"
                    className="field-input !px-2.5 !py-1.5 font-mono text-xs"
                    aria-label="Grup üyesi adı"
                  />
                  <input
                    type="text"
                    value={newMemberModel}
                    onChange={(e) => setNewMemberModel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addMember();
                      }
                    }}
                    placeholder="Model (ör. llama3.1)"
                    className="field-input !px-2.5 !py-1.5 font-mono text-xs"
                    aria-label="Grup üyesi modeli"
                  />
                  <input
                    type="text"
                    value={newMemberBase}
                    onChange={(e) => setNewMemberBase(e.target.value)}
                    placeholder={`Base URL (boş = ${DEFAULT_BASE_URL})`}
                    className="field-input !px-2.5 !py-1.5 font-mono text-xs"
                    aria-label="Grup üyesi base URL"
                  />
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={newMemberKey}
                      onChange={(e) => setNewMemberKey(e.target.value)}
                      placeholder="API anahtarı"
                      className="field-input min-w-0 flex-1 !px-2.5 !py-1.5 font-mono text-xs"
                      aria-label="Grup üyesi API anahtarı"
                    />
                    <button
                      type="button"
                      onClick={addMember}
                      disabled={!newMemberModel.trim()}
                      className="btn-signal !px-3 !py-1.5 text-xs disabled:opacity-40"
                    >
                      Ekle
                    </button>
                  </div>
                </div>
                <p className="mt-2 font-mono text-[10px] text-slate-600">
                  Üyeler bu cihazda (localStorage) saklanır; anahtarlar yalnızca buradan gönderilir.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit}>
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
                      doSend(input);
                    }
                  }}
                  rows={2}
                  placeholder="Komut yaz… (ör. Firefox'u aç)"
                  disabled={sending}
                  className="w-full resize-none bg-transparent px-4 pb-1 pt-3 text-[15px] leading-6 text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-60"
                />
                <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void toggleRecording()}
                      aria-label={recording ? "Kaydı durdur" : "Sesli komut"}
                      title={recording ? "Kaydı durdur" : "Sesli komut"}
                      aria-pressed={recording}
                      className={`flex h-9 w-9 items-center justify-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 ${
                        recording
                          ? "border-red-500/50 bg-red-500/15 text-red-300"
                          : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-amber-400/50 hover:text-amber-200"
                      }`}
                    >
                      <MicIcon className="h-4 w-4" />
                    </button>
                    <span className="hidden font-mono text-[10px] uppercase tracking-wider text-slate-600 sm:block">
                      Enter ↵ gönder · Shift+Enter satır
                    </span>
                  </div>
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
      </div>
    </div>
  );
}
