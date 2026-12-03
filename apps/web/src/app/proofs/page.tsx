import type { Metadata } from "next";
import Link from "next/link";
import { TheoremCard } from "@/components/TheoremCard";
import { SectionHead } from "@/components/Brand";
import { proofs, program } from "@/lib/server/release";
import { GROUPS, GROUP_LEAD, groupOf } from "@/lib/theorems";

export const metadata: Metadata = { title: "Proofs", description: "Every theorem about Lean Key, checked by Lean's kernel, with its statement and axioms." };

export default function ProofsPage() {
  const p = proofs();
  const prog = program();
  if (!p) return <div className="mx-auto max-w-[1280px] px-5 py-24 sm:px-8">The proofs have not been built yet (make -C program proofs).</div>;
  const axioms = [...new Set(p.theorems.flatMap((t) => t.axioms))].sort();
  const titled = p.theorems.filter((t) => t.title);
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Formal verification" title="Proofs" lead="Every theorem below is checked by Lean's kernel when the program is built. The list is generated from the build, not written by hand." />

      <div className="mt-10 grid gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Theorems", String(p.theorems.length), `${titled.length} headline, the rest lemmas`],
          ["sorry", "0", "the build refuses to write proofs.json otherwise"],
          ["Axioms", String(axioms.length), axioms.join(", ")],
          ["Program", prog ? `${prog.bytes.toLocaleString("en-US")} B` : "—", prog ? `sha256 ${prog.sha256.slice(0, 16)}…` : ""],
        ].map(([k, v, d]) => (
          <div key={k} className="bg-surface p-5">
            <div className="eyebrow">{k}</div>
            <div className="engraved mt-2 text-[38px] leading-none">{v}</div>
            <div className="mono mt-2 break-all text-[11px] text-muted">{d}</div>
          </div>
        ))}
      </div>
      <dl className="mono mt-4 grid gap-x-8 gap-y-1 text-[11.5px] text-muted sm:grid-cols-2">
        <div><dt className="inline">Lean </dt><dd className="inline text-ink">{p.lean}</dd></div>
        <div><dt className="inline">lean-svm </dt><dd className="inline text-ink">{p.leanSvm.rev.slice(0, 12)}</dd></div>
        <div><dt className="inline">commit </dt><dd className="inline text-ink">{p.commit ?? "none (the source tree is not a git checkout; see the source hash)"}</dd></div>
        <div><dt className="inline">source hash </dt><dd className="inline break-all text-ink">{p.sourceHash}</dd></div>
        <div><dt className="inline">program sha256 </dt><dd className="inline break-all text-ink">{p.program.sha256}</dd></div>
        <div><dt className="inline">proofs built </dt><dd className="inline text-ink">{p.generated}</dd></div>
        <div><dt className="inline">CI </dt><dd className="inline text-ink">no hosted CI yet: run make -C program proofs to reproduce</dd></div>
      </dl>

      <nav aria-label="Groups" className="mt-10 flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <a key={g} href={`#${g.replace(/\W+/g, "-").toLowerCase()}`} className="mono rounded-full border border-line px-3 py-1 text-[12px] text-muted hover:border-line-strong hover:text-ink">
            {g} · {p.theorems.filter((t) => groupOf(t) === g).length}
          </a>
        ))}
        <Link href="/docs/trust-boundaries" className="mono rounded-full border border-key-a/40 px-3 py-1 text-[12px] text-key-a hover:border-key-a">Trust boundaries</Link>
      </nav>

      {GROUPS.map((g) => {
        const list = p.theorems.filter((t) => groupOf(t) === g).sort((a, b) => Number(!!b.title) - Number(!!a.title));
        return (
          <section key={g} id={g.replace(/\W+/g, "-").toLowerCase()} className="pt-16">
            <h2 className="display text-[34px]">{g}</h2>
            <p className="mt-2 max-w-[680px] text-[15px] text-muted">{GROUP_LEAD[g]}</p>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {list.map((t) => <TheoremCard key={t.name} t={t} />)}
            </div>
          </section>
        );
      })}

      <section className="pt-20">
        <div className="rounded-[14px] border border-key-a/35 bg-surface p-7">
          <h2 className="display text-[30px]">Trust boundaries</h2>
          <p className="mt-3 max-w-[760px] text-[15px] leading-relaxed text-muted">
            A proof is about a model. These theorems are about the Lean specification and the SolanaM code that lean-svm compiles. They do not cover the lean-svm compiler itself, the sBPF runtime and validator, SHA-256 being a good hash, the TypeScript client, the extension, the RPC you use or your browser. The full list, and what each gap means for you, is in the documentation.
          </p>
          <Link href="/docs/trust-boundaries" className="draw mt-4 inline-block text-[14px] text-key-a">Read Trust boundaries →</Link>
        </div>
      </section>
    </div>
  );
}
