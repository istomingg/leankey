"use client";
/** The Open Key Challenge, as one card: the vault, its balance, its published owner key. */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { onLive } from "@/lib/live";
import { BAND, keyholePath, ringPaths } from "@/lib/illustrations";
import { AnimatedMetric } from "./LiveStrip";
import { Arrow, useCopy } from "../ui";

interface Challenge {
  vault: string | null;
  owner?: string;
  lamports?: string;
  ownerSecretBase58?: string | null;
  failedAttempts?: number;
  keyIndex?: string | null;
}

export function ChallengePreview(p: { network: string }) {
  const [c, setC] = useState<Challenge | null>(null);
  const { copied, copy } = useCopy();
  useEffect(() => {
    const load = () => fetch("/api/challenge").then((r) => r.json()).then(setC).catch(() => {});
    load();
    const off = onLive((e) => {
      if (e.challenge && !e.replay) setTimeout(load, 2000);
    });
    return off;
  }, []);
  const art = useMemo(() => ringPaths({ ...BAND, copies: 14 }, { size: 300, scale: 0.86 }), []);
  // the slow spin stops while the card is off screen
  const root = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!root.current) return;
    const io = new IntersectionObserver(([e]) => setInView(!!e?.isIntersecting));
    io.observe(root.current);
    return () => io.disconnect();
  }, [c?.vault]);
  if (c && !c.vault) return <p className="text-[15px] text-muted">The challenge vault is not set up on this network yet.</p>;
  const key = c?.ownerSecretBase58 ?? null;

  return (
    <div ref={root} data-paused={inView ? undefined : ""} className="glass ambient relative grid overflow-hidden lg:grid-cols-[0.9fr_1.1fr]">
      <div className="relative flex items-center justify-center border-b border-line p-8 lg:border-b-0 lg:border-r">
        <svg viewBox="0 0 300 300" className="h-auto w-full max-w-[300px] animate-[spin_120s_linear_infinite] motion-reduce:animate-none" aria-hidden="true">
          <defs>
            <linearGradient id="ch-ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--key-a-line)" />
              <stop offset="0.55" stopColor="var(--key-b-line)" />
              <stop offset="1" stopColor="var(--ice)" />
            </linearGradient>
          </defs>
          <g fill="none" stroke="url(#ch-ring)" strokeWidth={0.6}>
            {art.map((d, i) => <path key={i} d={d} />)}
          </g>
        </svg>
        <svg viewBox="0 0 300 300" className="pointer-events-none absolute h-auto w-full max-w-[300px]" aria-hidden="true">
          <path d={keyholePath(150, 150, 5)} fill="var(--ink)" />
        </svg>
        <span className="absolute left-5 top-5 rounded-full border border-key-a-line/40 bg-surface/80 px-2.5 py-1 text-[11px] font-medium uppercase tracking-[0.12em] text-key-a">{p.network}</span>
      </div>

      <div className="flex flex-col p-7 sm:p-9">
        <div className="text-[13px] font-medium text-muted">Balance of the challenge vault</div>
        <div className="mt-2 flex items-baseline gap-2">
          <AnimatedMetric value={c?.lamports ? Number(BigInt(c.lamports)) / 1e9 : null} decimals={4} className="engraved text-[clamp(48px,6vw,72px)] leading-none tabular-nums" />
          <span className="text-[16px] font-medium text-muted">SOL</span>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line">
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[12px] text-muted">Attempts refused</dt>
            <dd className="engraved mt-1 text-[26px] leading-none">{c?.failedAttempts ?? "—"}</dd>
          </div>
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[12px] text-muted">One-time key in use</dt>
            <dd className="engraved mt-1 text-[26px] leading-none">#{c?.keyIndex ?? "—"}</dd>
          </div>
        </dl>
        <div className="mt-5 rounded-[14px] border border-line bg-bg/70 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-medium text-muted">The owner&apos;s Ed25519 private key, published</span>
            {key && (
              <button type="button" onClick={() => copy(key)} className="rounded-full border border-line bg-surface px-3 py-1 text-[12px] font-medium transition-colors hover:border-line-strong">
                {copied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
          <code className="mono mt-2 block truncate text-[13px] text-ink">{key ? `${key.slice(0, 28)}…${key.slice(-6)}` : "…"}</code>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href="/challenge" className="btn btn-primary btn-lg">
            Try to take it
            <Arrow />
          </Link>
          <span className="text-[12.5px] text-muted">An experiment on {p.network}, not a proof of security.</span>
        </div>
      </div>
    </div>
  );
}
