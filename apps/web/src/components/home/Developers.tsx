"use client";
/** The CLI, in one card: the install line, three commands, a link to the reference. */
import Link from "next/link";
import { Arrow, useCopy } from "../ui";

export function Developers(p: { site: string; lastLine: string | null }) {
  const cmd = `curl -fsSL ${p.site}/install.sh | sh`;
  const { copied, copy } = useCopy();
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[0.85fr_1.15fr]">
      <div>
        <span className="tag tag-b">For developers</span>
        <h3 className="display mt-4 text-[clamp(28px,3vw,40px)]">
          Prefer a <span className="text-key-b">terminal?</span>
        </h3>
        <p className="mt-3 max-w-[420px] text-[15.5px] leading-relaxed text-muted">The same vault from a single binary, with a local validator built in.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/cli" className="btn btn-secondary btn-md">
            CLI reference
            <Arrow />
          </Link>
          <Link href="/docs/quickstart" className="btn btn-ghost btn-md">
            Quickstart
          </Link>
        </div>
      </div>
      <div className="overflow-hidden rounded-[12px] border border-line bg-terminal text-terminal-ink shadow-[var(--shadow-2)]">
        <button type="button" onClick={() => copy(cmd)} className="group flex w-full items-center gap-3 border-b border-line bg-code-head px-5 py-3 text-left" aria-label="Copy the install command">
          <span className="mono text-key-a">$</span>
          <code className="mono min-w-0 flex-1 truncate text-[13px]">{cmd}</code>
          <span className="rounded-[7px] border border-line bg-surface px-2 py-0.5 text-[12px] font-medium text-ink/80 transition-colors group-hover:border-key-a-line group-hover:text-key-a">{copied ? "Copied" : "Copy"}</span>
        </button>
        <pre className="mono overflow-x-auto px-5 py-4 text-[12.5px] leading-[1.9]">
          <span className="text-syn-com"># a seed, a vault, a withdrawal</span>
          {"\n"}
          <span className="select-none text-key-a">$</span> leankey keygen --out pq.seed{"\n"}
          <span className="select-none text-key-a">$</span> leankey open --owner id.json --pq pq.seed{"\n"}
          <span className="select-none text-key-a">$</span> leankey send {"<vault> <to>"} 1.0 --owner id.json --pq pq.seed
          {p.lastLine && (
            <>
              {"\n"}
              <span className="text-syn-type">{p.lastLine}</span>
            </>
          )}
        </pre>
      </div>
    </div>
  );
}
