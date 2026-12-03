/** Server-safe brand pieces: the mark, section headings, panels. */
import type { ReactNode } from "react";

export function Mark(p: { size?: number; className?: string }) {
  const s = p.size ?? 28;
  const r = s * 0.27;
  const cy = s / 2;
  const ax = s / 2 - r * 0.52;
  const bx = s / 2 + r * 0.52;
  const w = s / 11;
  return (
    <svg viewBox={`0 0 ${s} ${s}`} width={s} height={s} className={p.className} aria-hidden="true">
      <g fill="none" strokeWidth={w}>
        <circle cx={bx} cy={cy} r={r} stroke="var(--key-b-line)" />
        <circle cx={ax} cy={cy} r={r} stroke="var(--key-a-line)" />
        <path d={`M${bx - r} ${cy} A${r} ${r} 0 0 1 ${bx} ${cy - r}`} stroke="var(--key-b-line)" />
      </g>
    </svg>
  );
}

/**
 * Lean's way with headings: the last sentence (or, in a one-sentence title, the last word) is blue.
 * "Write software. Prove it correct." / "Lean in Action".
 */
export function Accent(p: { text: string }) {
  const t = p.text.trim();
  const dot = t.slice(0, -1).lastIndexOf(". ");
  const q = t.slice(0, -1).lastIndexOf("? ");
  const cut = Math.max(dot, q);
  if (cut > 0) return <>{t.slice(0, cut + 2)}<span className="optical-text">{t.slice(cut + 2)}</span></>;
  const sp = t.lastIndexOf(" ");
  if (sp < 0) return <>{t}</>;
  return <>{t.slice(0, sp + 1)}<span className="optical-text">{t.slice(sp + 1)}</span></>;
}

export function SectionHead(p: { eyebrow: string; title: ReactNode; lead?: ReactNode; id?: string; center?: boolean }) {
  return (
    <div className={`max-w-[780px] ${p.center ? "mx-auto text-center" : ""}`}>
      <span className="tag">{p.eyebrow}</span>
      <h2 id={p.id} className="display mt-5 text-[clamp(34px,4.4vw,56px)] leading-[1.06]">{typeof p.title === "string" ? <Accent text={p.title} /> : p.title}</h2>
      {p.lead && <p className={`mt-5 max-w-[600px] text-[18px] leading-relaxed text-muted ${p.center ? "mx-auto" : ""}`}>{p.lead}</p>}
    </div>
  );
}

export function Panel(p: { children: ReactNode; className?: string; tone?: "a" | "b" | "danger" }) {
  const edge = p.tone === "a" ? "border-key-a/35" : p.tone === "b" ? "border-key-b/35" : p.tone === "danger" ? "border-danger/45" : "border-line";
  return <div className={`rounded-[14px] border bg-surface ${edge} ${p.className ?? ""}`}>{p.children}</div>;
}

export function Check(p: { ok: boolean | null; children: ReactNode; detail?: ReactNode }) {
  const mark = p.ok === null ? "·" : p.ok ? "✓" : "✗";
  const color = p.ok === null ? "text-muted" : p.ok ? "text-key-b" : "text-danger";
  return (
    <li className="flex gap-3 border-b border-line py-2.5 last:border-0">
      <span className={`mono w-4 shrink-0 text-[15px] ${color}`} aria-label={p.ok === null ? "pending" : p.ok ? "pass" : "fail"}>
        {mark}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px]">{p.children}</span>
        {p.detail && <span className="mono mt-0.5 block break-all text-[12px] text-muted">{p.detail}</span>}
      </span>
    </li>
  );
}
