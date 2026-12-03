/** "One key" against "two keys": the idea in two panels, with sources for every number. */
import { BAND, keyholePath, ringPaths } from "@/lib/illustrations";

function OneKeyArt() {
  const S = 300;
  const paths = ringPaths({ ...BAND, copies: 9 }, { size: S, scale: 0.78 });
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="h-auto w-full max-w-[260px]" aria-hidden="true">
      <g fill="none" stroke="var(--muted)" strokeWidth={0.6} opacity={0.55}>
        {paths.map((d, i) => <path key={i} d={d} />)}
      </g>
      <path d={keyholePath(S / 2, S / 2, 4.2)} fill="var(--ink)" />
      {/* the single point of failure: one line out of the ring */}
      <line x1={S / 2} y1={S / 2 + 28} x2={S / 2} y2={S - 18} stroke="var(--danger)" strokeWidth={1} strokeDasharray="2 4" />
      <circle cx={S / 2} cy={S - 14} r={3.5} fill="var(--danger)" />
    </svg>
  );
}

function TwoKeysArt() {
  const S = 300;
  const off = 0.2 * S;
  const a = ringPaths({ ...BAND, copies: 11 }, { size: S, cx: S / 2 - off / 1.35, scale: 0.6 });
  const b = ringPaths({ ...BAND, copies: 11, k: 14, k2: 4 }, { size: S, cx: S / 2 + off / 1.35, scale: 0.6 });
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="h-auto w-full max-w-[300px]" aria-hidden="true">
      <defs>
        <linearGradient id="tk-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--key-a-line)" />
          <stop offset="1" stopColor="var(--ice)" />
        </linearGradient>
        <linearGradient id="tk-b" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--key-b-line)" />
          <stop offset="1" stopColor="var(--key-a-line)" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#tk-a)" strokeWidth={0.65}>
        {a.map((d, i) => <path key={i} d={d} />)}
      </g>
      <g fill="none" stroke="url(#tk-b)" strokeWidth={0.65}>
        {b.map((d, i) => <path key={i} d={d} />)}
      </g>
      <path d={keyholePath(S / 2 - off / 1.35, S / 2, 3.4)} fill="var(--ink)" />
      <path d={keyholePath(S / 2 + off / 1.35, S / 2, 3.4)} fill="var(--ink)" />
    </svg>
  );
}

export function TwoKeys() {
  return (
    <div className="grid gap-5 lg:grid-cols-[0.92fr_1.08fr]">
      <article className="porcelain flex flex-col p-8 sm:p-10">
        <div className="flex items-center justify-center py-2">
          <OneKeyArt />
        </div>
        <div className="mt-6 text-[13px] font-medium text-muted">Every wallet today</div>
        <h3 className="display mt-2 text-[clamp(26px,2.6vw,34px)]">One key moves everything.</h3>
        <p className="mt-3 max-w-[440px] text-[15.5px] leading-relaxed text-muted">One signature you are tricked into is enough. And Ed25519 is the kind of key a large quantum computer would break first.</p>
        <div className="mt-auto pt-8">
          <div className="flex items-baseline gap-3 border-t border-line pt-5">
            <span className="engraved text-[34px] leading-none">$83.85M</span>
            <span className="text-[13px] text-muted">taken by wallet drainers in 2025</span>
          </div>
          <p className="mt-2 text-[11.5px] text-muted">
            <a className="draw" href="https://drops.scamsniffer.io/scam-sniffer-2025-crypto-phishing-losses-fall-83-to-84-million/" target="_blank" rel="noreferrer">
              Scam Sniffer, 2025 report
            </a>{" "}
            (EVM chains, a lower bound) ·{" "}
            <a className="draw" href="https://www.coindesk.com/tech/2026/11/30/anthropic-s-claude-discovers-major-cryptography-breakthrough-but-researchers-say-bitcoin-and-ethereum-are-safe" target="_blank" rel="noreferrer">
              CoinDesk on curves and quantum
            </a>
          </p>
        </div>
      </article>

      <article className="glass ambient relative flex flex-col overflow-hidden p-8 sm:p-10">
        <div className="flex items-center justify-center">
          <TwoKeysArt />
        </div>
        <div className="mt-2 text-[13px] font-medium text-key-a">Lean Key</div>
        <h3 className="display mt-2 text-[clamp(26px,2.6vw,34px)]">Two keys of different kinds.</h3>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          <li className="rounded-[14px] border border-line bg-surface/70 p-4">
            <KeyDot tone="a" />
            <div className="mt-3 text-[15px] font-semibold">Your wallet</div>
            <div className="mt-1 text-[13.5px] text-muted">Ed25519. Signs every transaction, as it does today.</div>
          </li>
          <li className="rounded-[14px] border border-line bg-surface/70 p-4">
            <KeyDot tone="b" />
            <div className="mt-3 text-[15px] font-semibold">A one-time key</div>
            <div className="mt-1 text-[13.5px] text-muted">Hash-based, post-quantum. Signs one withdrawal, then is replaced.</div>
          </li>
        </ul>
        <p className="mt-auto pt-6 text-[13px] text-muted">A withdrawal needs both. You still decide what you approve, in both places.</p>
      </article>
    </div>
  );
}

function KeyDot(p: { tone: "a" | "b" }) {
  return (
    <span className="relative inline-flex size-8 items-center justify-center rounded-full" style={{ background: `color-mix(in srgb, var(--key-${p.tone}-line) 12%, transparent)` }} aria-hidden="true">
      <span className="size-3 rounded-full border-2" style={{ borderColor: `var(--key-${p.tone}-line)` }} />
    </span>
  );
}
