/** Lean source, highlighted the way Lean's own editor panes look: keywords, types, symbols, comments. */
import type { ReactNode } from "react";

const KEYWORDS = new Set(["theorem", "lemma", "def", "by", "fun", "let", "have", "show", "from", "if", "then", "else", "match", "with", "do", "where", "exact", "intro", "simp", "omega", "decide"]);
const RE = /(\/--[\s\S]*?-\/|--[^\n]*)|("(?:[^"\\\n]|\\.)*")|(#print\b|#check\b)|(∀|∃|→|←|↔|∧|∨|¬|≠|≤|≥|⟨|⟩|λ|⊢|:=)|(\b\d+\b)|(\b[A-Za-z_][\w.'?!]*)/g;

export function highlightLean(code: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of code.matchAll(RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(code.slice(last, at));
    const [t, com, str, cmd, sym, num, word] = m;
    if (com) out.push(<span key={i++} className="text-syn-com">{com}</span>);
    else if (str) out.push(<span key={i++} className="text-syn-str">{str}</span>);
    else if (cmd) out.push(<span key={i++} className="font-semibold text-syn-kw">{cmd}</span>);
    else if (sym) out.push(<span key={i++} className="text-key-a">{sym}</span>);
    else if (num) out.push(<span key={i++} className="text-syn-num">{num}</span>);
    else if (word && KEYWORDS.has(word)) out.push(<span key={i++} className="font-semibold text-syn-kw">{word}</span>);
    else if (word && /^[A-Z]/.test(word)) out.push(<span key={i++} className="text-syn-type">{word}</span>);
    else out.push(t);
    last = at + t.length;
  }
  if (last < code.length) out.push(code.slice(last));
  return out;
}

export function LeanCode(p: { code: string }) {
  return <>{highlightLean(p.code)}</>;
}
