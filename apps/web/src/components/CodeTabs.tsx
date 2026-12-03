"use client";
/** One code sample in several languages: tabs, a copy button, light highlighting, no line wrapping. */
import { useState, type ReactNode } from "react";
import { useCopy } from "./ui";

export type Lang = "ts" | "py" | "rust" | "sh";
export interface CodeTab {
  id: string;
  label: string;
  file: string;
  lang: Lang;
  code: string;
}

const KEYWORDS: Record<Lang, string[]> = {
  ts: ["import", "from", "const", "let", "new", "await", "async", "return", "true", "false"],
  py: ["import", "from", "def", "return", "True", "False", "None", "print"],
  rust: ["use", "fn", "let", "mut", "pub", "struct", "impl", "Ok", "Some", "true", "false", "vec"],
  sh: ["leankey", "solana", "solana-keygen"],
};

/** Comments, strings, numbers and keywords; everything else stays plain. */
function highlight(code: string, lang: Lang) {
  const comment = lang === "py" || lang === "sh" ? "#[^\\n]*" : "\\/\\/[^\\n]*";
  const re = new RegExp(`(${comment})|("(?:[^"\\\\\\n]|\\\\.)*")|(\\b\\d[\\d_]*n?\\b)|(\\b[A-Za-z_][\\w-]*\\b)|(\\$ )`, "g");
  const kw = new Set(KEYWORDS[lang]);
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [t, c, s, n, w, prompt] = m;
    if (c) out.push(<span key={i++} className="text-syn-com">{c}</span>);
    else if (s) out.push(<span key={i++} className="text-syn-str">{s}</span>);
    else if (n) out.push(<span key={i++} className="text-syn-num">{n}</span>);
    else if (prompt) out.push(<span key={i++} className="select-none text-key-a">{prompt}</span>);
    else if (w && kw.has(w)) out.push(<span key={i++} className="font-semibold text-syn-kw">{w}</span>);
    else out.push(t);
    last = m.index + t.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

export function CodeTabs(p: { tabs: CodeTab[]; className?: string }) {
  const [active, setActive] = useState(p.tabs[0]!.id);
  const { copied, copy } = useCopy();
  const tab = p.tabs.find((t) => t.id === active) ?? p.tabs[0]!;
  return (
    <div className={`overflow-hidden rounded-[12px] border border-line bg-terminal text-terminal-ink shadow-[var(--shadow-2)] ${p.className ?? ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-code-head px-3 sm:px-4">
        <div role="tablist" aria-label="Language" className="flex flex-wrap">
          {p.tabs.map((t) => {
            const on = t.id === tab.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActive(t.id)}
                className={`relative px-3.5 py-3 text-[13px] font-medium transition-colors ${on ? "text-key-a" : "text-muted hover:text-ink"}`}
              >
                {t.label}
                <span className={`absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-key-a-line ${on ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-3">
          <span className="mono hidden text-[11px] text-muted md:inline">{tab.file}</span>
          <button type="button" onClick={() => copy(tab.code)} className="rounded-[7px] border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-ink/80 transition-colors hover:border-key-a-line hover:text-key-a">
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre role="tabpanel" className="mono max-h-[560px] overflow-auto p-5 text-[12px] leading-[1.75]">
        <code>{highlight(tab.code, tab.lang)}</code>
      </pre>
    </div>
  );
}
