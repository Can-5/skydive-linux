import { useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "./icons";

/**
 * Hafif, güvenli markdown-lite (yeni bağımlılık yok).
 * Destek: ```kod bloğu``` (kopyala butonuyla), # başlık, - / 1. liste,
 * **kalın**, *italik*, `kod`, [metin](https://...) güvenli linkler.
 * Hiçbir zaman dangerouslySetInnerHTML kullanmaz; React metin düğümleriyle basar.
 */

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* pano erişimi yoksa sessizce geç */
    }
  };
  return (
    <div className="group relative my-2 overflow-hidden rounded-xl border border-white/10 bg-black/40">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
          {lang || "kod"}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label="Kodu kopyala"
          className="flex items-center gap-1 rounded-md px-1.5 py-1 font-mono text-[10px] text-slate-400 transition hover:bg-white/10 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70"
        >
          {copied ? (
            <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
          ) : (
            <CopyIcon className="h-3.5 w-3.5" />
          )}
          {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 font-mono text-[13px] leading-5 text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const INLINE_RE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\n]+\*)|(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;

function renderInline(text: string, keyPrefix: string): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  INLINE_RE.lastIndex = 0;
  while ((m = INLINE_RE.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("`")) {
      parts.push(
        <code
          key={key}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[0.85em] text-amber-100"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("**")) {
      parts.push(
        <strong key={key} className="font-semibold text-slate-50">
          {renderInline(tok.slice(2, -2), key)}
        </strong>
      );
    } else if (tok.startsWith("*")) {
      parts.push(
        <em key={key} className="text-slate-100">
          {renderInline(tok.slice(1, -1), key)}
        </em>
      );
    } else {
      const link = tok.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) {
        parts.push(
          <a
            key={key}
            href={link[2]}
            target="_blank"
            rel="noreferrer noopener"
            className="text-signal underline decoration-amber-400/40 underline-offset-2 hover:text-amber-300"
          >
            {link[1]}
          </a>
        );
      } else {
        parts.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export default function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let b = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Kod bloğu
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim().split(/\s+/)[0] || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // kapanış fence'i atla (varsa)
      blocks.push(
        <CodeBlock key={`b${b++}`} code={codeLines.join("\n")} lang={lang} />
      );
      continue;
    }

    // Boş satır
    if (!trimmed) {
      i++;
      continue;
    }

    // Başlık
    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const cls =
        level === 1
          ? "mt-3 mb-1.5 text-lg font-bold text-white first:mt-0"
          : level === 2
            ? "mt-3 mb-1.5 text-base font-bold text-white first:mt-0"
            : "mt-2.5 mb-1 text-sm font-bold text-slate-100 first:mt-0";
      const Tag = level === 1 ? "h3" : level === 2 ? "h4" : "h5";
      blocks.push(
        <Tag key={`b${b++}`} className={cls}>
          {renderInline(heading[2], `h${b}`)}
        </Tag>
      );
      i++;
      continue;
    }

    // Liste (madde veya numaralı)
    const isUl = /^[-*]\s+/.test(trimmed);
    const isOl = /^\d+[.)]\s+/.test(trimmed);
    if (isUl || isOl) {
      const items: string[] = [];
      while (i < lines.length) {
        const t = lines[i].trim();
        if (isUl && /^[-*]\s+/.test(t)) {
          items.push(t.replace(/^[-*]\s+/, ""));
          i++;
        } else if (isOl && /^\d+[.)]\s+/.test(t)) {
          items.push(t.replace(/^\d+[.)]\s+/, ""));
          i++;
        } else {
          break;
        }
      }
      const itemNodes = items.map((it, idx) => (
        <li
          key={idx}
          className="break-words text-[15px] leading-6 text-slate-200"
        >
          {renderInline(it, `li${b}-${idx}`)}
        </li>
      ));
      blocks.push(
        isUl ? (
          <ul key={`b${b++}`} className="my-1.5 list-disc space-y-1 pl-5 marker:text-signal">
            {itemNodes}
          </ul>
        ) : (
          <ol key={`b${b++}`} className="my-1.5 list-decimal space-y-1 pl-5 marker:text-slate-500">
            {itemNodes}
          </ol>
        )
      );
      continue;
    }

    // Paragraf: art arda gelen düz satırları birleştir
    const paraLines: string[] = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        t.startsWith("```") ||
        /^(#{1,3})\s+/.test(t) ||
        /^[-*]\s+/.test(t) ||
        /^\d+[.)]\s+/.test(t)
      ) {
        break;
      }
      paraLines.push(t);
      i++;
    }
    blocks.push(
      <p key={`b${b++}`} className="my-1.5 break-words text-[15px] leading-6 text-slate-200 first:mt-0 last:mb-0">
        {renderInline(paraLines.join(" "), `p${b}`)}
      </p>
    );
  }

  return <div className="min-w-0">{blocks}</div>;
}
