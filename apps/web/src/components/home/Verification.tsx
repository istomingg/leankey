/** Formal verification, compact: four properties, the counts, one real theorem, a link to all. */
import Link from "next/link";
import type { ReactNode } from "react";
import type { Theorem } from "@/lib/server/release";
import { sourceHref } from "@/lib/theorems";
import { Arrow } from "../ui";
import { LeanCode } from "../LeanCode";

const PROPS: { name: string; line: string; icon: ReactNode }[] = [
  { name: "public_owner_key_cannot_move_funds", line: "The owner's wallet key alone moves nothing.", icon: <OneKeyIcon /> },
  { name: "withdraw_requires_valid_wots", line: "Every withdrawal carries a valid one-time hash signature.", icon: <ChainIcon /> },
  { name: "intent_binds_transfer", line: "The signature covers exactly this transfer and no other.", icon: <SealIcon /> },
  { name: "withdraw_rotates_key", line: "After each withdrawal the key moves to the next one.", icon: <RotateIcon /> },
];

export function Verification(p: { theorems: Theorem[]; axioms: number }) {
  const find = (n: string) => p.theorems.find((t) => t.name.endsWith(`.${n}`));
  const shown = find("public_owner_key_cannot_move_funds");
  const sorry = 0; // proofs.json is only written when no theorem uses sorry
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col">
        <dl className="porcelain grid grid-cols-3 divide-x divide-line">
          {[
            [String(p.theorems.length), "theorems"],
            [String(sorry), "sorry"],
            [String(p.axioms), "standard axioms"],
          ].map(([v, l]) => (
            <div key={l} className="px-5 py-5">
              <dd className="engraved text-[clamp(30px,3vw,40px)] leading-none">{v}</dd>
              <dt className="mt-2 text-[12.5px] text-muted">{l}</dt>
            </div>
          ))}
        </dl>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {PROPS.map((x) => {
            const t = find(x.name);
            return (
              <li key={x.name} className="porcelain flex flex-col p-5">
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-[10px] border border-key-a-line/25 bg-key-a-line/8 text-key-a">{x.icon}</span>
                  {t && (
                    <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-key-b">
                      <span className="size-1.5 rounded-full bg-key-b-line" />
                      Kernel-checked
                    </span>
                  )}
                </div>
                <p className="mt-4 text-[15px] font-medium leading-snug">{x.line}</p>
                {t && (
                  <Link href={sourceHref(t)} className="mono draw mt-auto self-start pt-3 text-[11px] text-muted hover:text-ink">
                    {x.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-col overflow-hidden rounded-[12px] border border-line bg-terminal text-terminal-ink shadow-[var(--shadow-2)]">
        <div className="flex items-center justify-between border-b border-line bg-code-head px-5 py-2.5">
          <span className="mono text-[11.5px] text-muted">{shown ? `${shown.file.replace(/^program\//, "")}:${shown.line}` : "Twokey/Proofs"}</span>
          <span className="text-[12px] font-semibold text-key-a">✓ Checked by Lean</span>
        </div>
        <pre className="mono flex-1 overflow-x-auto whitespace-pre-wrap p-5 [overflow-wrap:anywhere] text-[12.5px] leading-[1.75]">
          {shown ? <LeanCode code={shown.statement} /> : "proofs.json has not been built yet"}
          {shown && (
            <>
              {"\n\n"}
              <LeanCode code={`#print axioms ${shown.name}`} />
              {"\n"}
              <span className="text-syn-com">
                &apos;{shown.name}&apos; depends on axioms: [{shown.axioms.join(", ")}]
              </span>
            </>
          )}
        </pre>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-code-head px-5 py-3.5">
          <span className="text-[12.5px] text-muted">Proofs of specific properties. Not an audit.</span>
          <Link href="/proofs" className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-key-a">
            All {p.theorems.length} theorems
            <Arrow />
          </Link>
        </div>
      </div>
    </div>
  );
}

const ic = { width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function OneKeyIcon() {
  return (
    <svg {...ic}>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M5.4 14.6 14.6 5.4" />
    </svg>
  );
}
function ChainIcon() {
  return (
    <svg {...ic}>
      {[4, 8, 12, 16].map((x, i) => (
        <g key={x}>
          <path d={`M${x} 3v14`} opacity={0.35} />
          <circle cx={x} cy={[13, 7, 10, 5][i]} r="1.3" fill="currentColor" />
        </g>
      ))}
    </svg>
  );
}
function SealIcon() {
  return (
    <svg {...ic}>
      <path d="M10 2.8 12 4.3l2.4-.2.7 2.3 2 1.4-.8 2.2.8 2.2-2 1.4-.7 2.3-2.4-.2-2 1.5-2-1.5-2.4.2-.7-2.3-2-1.4.8-2.2-.8-2.2 2-1.4.7-2.3 2.4.2z" />
      <path d="M7.3 10.2 9.2 12l3.5-3.8" />
    </svg>
  );
}
function RotateIcon() {
  return (
    <svg {...ic}>
      <path d="M15.5 9A5.6 5.6 0 0 0 5.2 6.6M4.5 11a5.6 5.6 0 0 0 10.3 2.4" />
      <path d="M5 3.5v3.3h3.3M15 16.5v-3.3h-3.3" />
    </svg>
  );
}
