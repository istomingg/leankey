/** Who can move the funds in a vault: a comparison with icons, every condition kept. */
import Link from "next/link";
import type { ReactNode } from "react";

type State = "yes" | "no" | "conditional";

const ROWS: { icon: ReactNode; who: string; state: State; why: ReactNode }[] = [
  { icon: <BothIcon />, who: "You, with both keys", state: "yes", why: "Your wallet and the one-time key, for every withdrawal." },
  { icon: <HookIcon />, who: "A drainer with your wallet's signature", state: "no", why: "Has no one-time hash signature." },
  { icon: <QubitIcon />, who: "A quantum computer with your Ed25519 key", state: "no", why: "Breaks the curve, not the hash chains." },
  { icon: <WordsIcon />, who: "Someone with only your 24 words", state: "no", why: "Your wallet has to sign too." },
  {
    icon: <ProgramIcon />,
    who: "The Lean Key team",
    state: "conditional",
    why: (
      <>
        No admin path, proven. But while the program is upgradeable, its upgrade authority is trusted:{" "}
        <Link href="/verify" className="draw text-ink">
          check it on /verify
        </Link>
        .
      </>
    ),
  },
];

export function SecurityModel() {
  return (
    <div className="porcelain overflow-hidden">
      <div className="hidden grid-cols-[1.25fr_170px_1.4fr] gap-6 border-b border-line px-7 py-3.5 text-[12.5px] font-medium text-muted md:grid">
        <span>Who</span>
        <span>Can they move funds?</span>
        <span>Why</span>
      </div>
      <ul>
        {ROWS.map((r) => (
          <li key={r.who} className="grid gap-x-6 gap-y-2 border-b border-line px-5 py-5 transition-colors duration-300 last:border-0 hover:bg-surface-2/45 sm:px-7 md:grid-cols-[1.25fr_170px_1.4fr] md:items-center">
            <div className="flex items-center gap-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-line bg-bg text-ink">{r.icon}</span>
              <span className="text-[15.5px] font-medium">{r.who}</span>
            </div>
            <StateBadge state={r.state} />
            <p className="text-[14px] leading-relaxed text-muted">{r.why}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StateBadge(p: { state: State }) {
  if (p.state === "yes")
    return (
      <span className="inline-flex items-center gap-2 text-[14px] font-medium text-key-a">
        <span className="flex size-6 items-center justify-center rounded-full bg-[linear-gradient(135deg,var(--key-a-line),var(--key-b-line))]">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        Yes
      </span>
    );
  if (p.state === "no")
    return (
      <span className="inline-flex items-center gap-2 text-[14px] font-medium text-ink">
        <span className="flex size-6 items-center justify-center rounded-full border border-line-strong">
          <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </span>
        No
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2 text-[14px] font-medium text-key-b">
      <span className="relative flex size-6 items-center justify-center overflow-hidden rounded-full border border-key-b-line">
        <span className="absolute inset-y-0 left-0 w-1/2 bg-key-b-line/25" />
        <span className="mono relative text-[11px] font-semibold">!</span>
      </span>
      Conditional
    </span>
  );
}

const ic = { width: 20, height: 20, viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
function BothIcon() {
  return (
    <svg {...ic}>
      <circle cx="7.5" cy="10" r="4.5" stroke="var(--key-a-line)" />
      <circle cx="12.5" cy="10" r="4.5" stroke="var(--key-b-line)" />
    </svg>
  );
}
function HookIcon() {
  return (
    <svg {...ic}>
      <path d="M12 3v8.5a3.5 3.5 0 1 1-7 0V10" />
      <path d="M5 10 3.5 11.8" />
      <circle cx="12" cy="3" r="1" />
    </svg>
  );
}
function QubitIcon() {
  return (
    <svg {...ic}>
      <circle cx="10" cy="10" r="6.5" />
      <ellipse cx="10" cy="10" rx="6.5" ry="2.4" />
      <path d="M10 10 13 6" />
      <circle cx="13" cy="6" r="0.9" fill="currentColor" />
    </svg>
  );
}
function WordsIcon() {
  return (
    <svg {...ic}>
      {[4.5, 10, 15.5].flatMap((y) => [3, 9].map((x) => <path key={`${x}-${y}`} d={`M${x} ${y}h${x === 3 ? 4 : 8}`} />))}
    </svg>
  );
}
function ProgramIcon() {
  return (
    <svg {...ic}>
      <path d="M10 2.5 16.5 6.2v7.6L10 17.5 3.5 13.8V6.2z" />
      <circle cx="10" cy="10" r="2" />
    </svg>
  );
}
