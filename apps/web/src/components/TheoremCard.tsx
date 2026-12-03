import Link from "next/link";
import type { Theorem } from "@/lib/server/release";
import { sourceHref } from "@/lib/theorems";

export function TheoremCard(p: { t: Theorem; compact?: boolean }) {
  const t = p.t;
  const short = t.name.split(".").pop()!;
  return (
    <article id={short} className="flex flex-col rounded-[14px] border border-line bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold leading-snug">{t.title ?? short}</h3>
          <div className="mono mt-1 break-all text-[12px] text-key-a">{short}</div>
        </div>
        <span className="mono shrink-0 rounded-full border border-key-b/45 px-2 py-0.5 text-[10px] tracking-[0.08em] text-key-b">✓ kernel-checked</span>
      </div>
      {t.doc && !p.compact && <p className="mt-3 text-[14px] leading-relaxed text-muted">{t.doc.replace(/\*\*[^*]+\*\*\s*/, "")}</p>}
      {t.doc && p.compact && <p className="mt-3 line-clamp-3 text-[14px] leading-relaxed text-muted">{t.doc.replace(/\*\*[^*]+\*\*\s*/, "")}</p>}
      <pre className="mono mt-4 max-h-[220px] overflow-auto whitespace-pre-wrap rounded-[10px] border border-line bg-bg p-3 text-[11.5px] leading-[1.6] text-ink">{t.statement}</pre>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4 text-[11px]">
        <span className="mono text-muted">axioms: {t.axioms.length ? t.axioms.join(", ") : "none"}</span>
        <Link href={sourceHref(t)} className="mono draw text-muted hover:text-ink">
          {t.file.replace(/^program\//, "")}:{t.line}
        </Link>
      </div>
    </article>
  );
}
