import { useEffect, useState } from "react";
import { listDirectory, type DirEntry } from "../lib/api";
import { AlertIcon, FolderIcon, SpinnerIcon, XIcon } from "./icons";

/**
 * Ev dizini dosya gezgini. Bir dosyaya tıklamak yolunu komut satırına ekler.
 * Rust tarafı `list_directory` yalnızca ev dizini içini listeler.
 */

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export default function FilesPanel({
  onInsert,
  onClose,
}: {
  onInsert: (path: string) => void;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [curPath, setCurPath] = useState("");
  const [pathInput, setPathInput] = useState("");

  const load = async (p?: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await listDirectory(p || undefined);
      setEntries(list);
      setCurPath(p ?? "");
      setPathInput(p ?? "");
    } catch (err) {
      setEntries(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPath = (e: React.FormEvent) => {
    e.preventDefault();
    let p = pathInput.trim();
    if (p === "~") p = "";
    else if (p.startsWith("~/")) p = p.slice(2);
    void load(p || undefined);
  };

  const goUp = () => {
    if (!curPath) return;
    const parent = curPath
      .replace(/\/+$/, "")
      .split("/")
      .slice(0, -1)
      .join("/");
    void load(parent || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Dosya gezgini"
      onClick={onClose}
    >
      <div
        className="animate-modal-in flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-ink-900 shadow-cockpit"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.07] px-5">
          <p className="eyebrow flex items-center gap-2">
            <FolderIcon className="h-4 w-4 text-signal" />
            Dosya Gezgini
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dosya gezginini kapat"
            className="icon-btn"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={submitPath}
          className="flex shrink-0 items-center gap-2 border-b border-white/[0.07] px-5 py-3"
        >
          <button
            type="button"
            onClick={goUp}
            disabled={!curPath}
            className="btn-ghost !px-3 !py-2 text-xs disabled:opacity-40"
            title="Üst klasöre çık"
          >
            ↑ Üst
          </button>
          <label htmlFor="files-path" className="sr-only">
            Klasör yolu
          </label>
          <input
            id="files-path"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="~/Belgeler veya İndirilenler"
            className="field-input min-w-0 flex-1 font-mono text-[13px]"
          />
          <button type="submit" className="btn-signal shrink-0 !px-3.5 !py-2 text-xs">
            Git
          </button>
        </form>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {loading ? (
            <p className="flex items-center gap-2 px-2 py-6 text-sm text-slate-400">
              <SpinnerIcon className="h-4 w-4 text-signal" /> Listeleniyor…
            </p>
          ) : error ? (
            <p
              role="alert"
              className="mx-2 mt-3 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
            >
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{error}</span>
            </p>
          ) : entries && entries.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-slate-500">
              Bu klasör boş.
            </p>
          ) : (
            entries?.map((entry) => (
              <button
                key={entry.path}
                type="button"
                onClick={() =>
                  entry.is_dir ? void load(entry.path) : onInsert(entry.path)
                }
                title={entry.is_dir ? "Aç" : "Komuta ekle"}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
              >
                {entry.is_dir ? (
                  <FolderIcon className="h-5 w-5 shrink-0 text-signal" />
                ) : (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-white/[0.07] font-mono text-[8px] font-bold uppercase text-slate-400">
                    {(entry.name.split(".").pop() ?? "").slice(0, 3) || "•"}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-200">
                    {entry.name}
                  </span>
                  <span className="block truncate font-mono text-[10px] text-slate-600">
                    {entry.path}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] text-slate-500">
                  {entry.is_dir ? "klasör" : formatSize(entry.size)}
                </span>
              </button>
            ))
          )}
        </div>

        <p className="shrink-0 border-t border-white/[0.07] px-5 py-2.5 font-mono text-[10px] uppercase tracking-wider text-slate-600">
          Klasöre tıklayınca açılır · Dosyaya tıklayınca yolu komuta eklenir
        </p>
      </div>
    </div>
  );
}
