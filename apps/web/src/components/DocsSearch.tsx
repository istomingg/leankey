"use client";
import { useMemo, useState } from "react";
import Link from "next/link";

type Index = { slug: string; title: string; section: string; headings: { text: string; id: string }[] }[];

export function DocsSearch(p: { index: Index }) {
  const [q, setQ] = useState("");
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const out: { href: string; page: string; text: string }[] = [];
    for (const d of p.index) {
      if (d.title.toLowerCase().includes(s)) out.push({ href: `/docs/${d.slug}`, page: d.section, text: d.title });
      for (const h of d.headings) if (h.text.toLowerCase().includes(s)) out.push({ href: `/docs/${d.slug}#${h.id}`, page: d.title, text: h.text });
    }
    return out.slice(0, 12);
  }, [q, p.index]);
  return (
    <div className="relative">
      <label htmlFor="docs-search" className="sr-only">Search the docs</label>
      <input
        id="docs-search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search headings"
        className="h-10 w-full rounded-[10px] border border-line-strong bg-bg px-3 text-[13px] outline-none focus:border-key-a"
      />
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-[360px] w-full overflow-auto rounded-[10px] border border-line-strong bg-surface py-1">
          {hits.map((h) => (
            <li key={h.href}>
              <Link href={h.href} onClick={() => setQ("")} className="block px-3 py-2 hover:bg-surface-2">
                <span className="block text-[13px]">{h.text}</span>
                <span className="block text-[11px] text-muted">{h.page}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && hits.length === 0 && <p className="mt-2 text-[12px] text-muted">No heading matches.</p>}
    </div>
  );
}
