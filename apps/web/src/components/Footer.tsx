import Link from "next/link";
import { getSettings } from "@/lib/server/settings";
import { NETWORK, PROGRAM } from "@/lib/server/config";
import { Mark } from "./Brand";

const COLS: [string, [string, string][]][] = [
  ["Product", [["App", "/app"], ["Extension", "/extension"], ["CLI", "/cli"], ["Open Key Challenge", "/challenge"]]],
  ["Trust", [["Proofs", "/proofs"], ["Verify", "/verify"], ["Security", "/security"], ["Trust boundaries", "/docs/trust-boundaries"]]],
  ["Docs", [["Overview", "/docs"], ["Quickstart", "/docs/quickstart"], ["Threat model", "/docs/threat-model"], ["FAQ", "/docs/faq"]]],
];

export function Footer() {
  const s = getSettings();
  const net = NETWORK.charAt(0).toUpperCase() + NETWORK.slice(1);
  return (
    <footer className="mt-28 border-t border-line lg:mt-36">
      <div className="mx-auto grid max-w-[1240px] gap-12 px-5 py-16 sm:px-8 md:grid-cols-[1.5fr_repeat(3,1fr)]">
        <div>
          <Link href="/" className="inline-flex items-center gap-3" aria-label="Lean Key home">
            <Mark size={34} />
            <span className="text-[21px] font-bold tracking-[-0.035em] text-heading">Lean <span className="text-key-a">Key</span></span>
          </Link>
          <p className="mt-5 max-w-[330px] text-[14.5px] leading-relaxed text-muted">Two keys. One vault. A non-custodial Solana vault; the server never sees a key.</p>
          <p className="mono mt-5 break-all text-[11px] text-muted">{PROGRAM ? `program ${PROGRAM}` : `program on ${net}: not deployed yet`}</p>
        </div>
        {COLS.map(([title, links]) => (
          <div key={title}>
            <div className="text-[13px] font-semibold">{title}</div>
            <ul className="mt-4 space-y-3">
              {links.map(([l, h]) => (
                <li key={h}>
                  <Link href={h} className="draw text-[14px] text-muted hover:text-ink">{l}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-6 gap-y-2 px-5 py-6 text-[12.5px] text-muted sm:px-8">
          <Link href="/terms" className="draw hover:text-ink">Terms</Link>
          <Link href="/privacy" className="draw hover:text-ink">Privacy</Link>
          {s.githubUrl && <a href={s.githubUrl} className="draw hover:text-ink" target="_blank" rel="noreferrer">GitHub</a>}
          {s.xUrl && <a href={s.xUrl} className="draw hover:text-ink" target="_blank" rel="noreferrer">X</a>}
          {s.telegramUrl && <a href={s.telegramUrl} className="draw hover:text-ink" target="_blank" rel="noreferrer">Telegram</a>}
          <span className="ml-auto">No trackers. No accounts. No custody.</span>
        </div>
      </div>
    </footer>
  );
}
