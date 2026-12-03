"use client";
/** The numbers under the hero: real ones only, read from the chain through /api/stats. */
import { useEffect, useRef, useState } from "react";
import { onLive } from "@/lib/live";

interface Stats {
  vaultsOpened: number;
  vaultsOpen: number;
  lamportsSecured: string;
  withdrawals: number;
  failedAttempts: number;
  challengeLamports: string | null;
  challengeFailedAttempts: number;
  network: string;
  updatedAt: number;
}

/** A number that eases from its last value to the new one. */
export function AnimatedMetric(p: { value: number | null; decimals?: number; className?: string }) {
  const [shown, setShown] = useState<number | null>(p.value);
  const from = useRef<number | null>(p.value);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (p.value === null) return;
    const a = from.current ?? 0;
    const b = p.value;
    from.current = b;
    if (a === b || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(b);
      return;
    }
    if (shown !== null) setFlash(true);
    const t0 = performance.now();
    const dur = 1100;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step);
      else setTimeout(() => setFlash(false), 600);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.value]);
  const d = p.decimals ?? 0;
  return (
    <span className={`${p.className ?? ""} transition-colors duration-700 ${flash ? "text-key-a" : ""}`}>
      {shown === null ? "—" : shown.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}
    </span>
  );
}

export function LiveStrip(p: { network: string; challenge: boolean }) {
  const [s, setS] = useState<Stats | null>(null);
  const [err, setErr] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/stats")
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((j) => live && (setS(j), setErr(false)))
        .catch(() => live && setErr(true));
    load();
    const t = setInterval(load, 30_000);
    const off = onLive((e) => {
      if (e.replay) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(load, 2500);
    });
    return () => {
      live = false;
      clearInterval(t);
      off();
    };
  }, []);

  const sol = (l: string | null | undefined) => (l === null || l === undefined ? null : Number(BigInt(l)) / 1e9);
  const all: { label: string; value: number | null; decimals?: number; unit?: string; sub: string; challenge?: boolean }[] = [
    { label: "Vaults opened", value: s ? s.vaultsOpened : null, sub: s ? `${s.vaultsOpen} open now` : "" },
    { label: "Held in vaults", value: s ? sol(s.lamportsSecured) : null, decimals: 2, unit: "SOL", sub: "in open vaults" },
    { label: "Withdrawals", value: s ? s.withdrawals : null, sub: "each with two signatures" },
    { label: "Challenge balance", value: s ? sol(s.challengeLamports) : null, decimals: 2, unit: "SOL", sub: "behind a public owner key", challenge: true },
    { label: "Refused attempts", value: s ? s.challengeFailedAttempts : null, sub: "on the challenge vault", challenge: true },
  ];
  // the challenge numbers only where a challenge vault exists
  const items = all.filter((x) => p.challenge || !x.challenge);
  const n = items.length;

  return (
    <section aria-label="Live numbers from the chain" className="mx-auto max-w-[1240px] px-5 sm:px-8">
      <div className="porcelain overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-3">
          <span className="flex items-center gap-2.5 text-[12.5px] text-muted">
            <span className="live-dot" aria-hidden="true" />
            <span>
              <span className="font-medium text-ink">{cap(s?.network ?? p.network)}</span> · read from the chain
            </span>
          </span>
          <span className="mono text-[11px] text-muted">{err ? "chain unreachable, retrying" : s ? new Date(s.updatedAt).toLocaleTimeString("en-GB") : "reading…"}</span>
        </div>
        <div className={`grid grid-cols-2 ${n === 5 ? "md:grid-cols-5" : "md:grid-cols-3"}`}>
          {items.map((x, i) => (
            <div key={x.label} className={`px-6 py-6 ${i % 2 ? "border-l" : ""} ${i > 0 && i % 2 === 0 ? "md:border-l" : ""} ${i >= 2 ? "border-t md:border-t-0" : ""} ${i === n - 1 && n % 2 ? "col-span-2 md:col-span-1" : ""} border-line`}>
              <div className="text-[12.5px] font-medium text-muted">{x.label}</div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <AnimatedMetric value={x.value} decimals={x.decimals} className="engraved text-[clamp(30px,3vw,42px)] leading-none tabular-nums" />
                {x.unit && <span className="text-[13px] font-medium text-muted">{x.unit}</span>}
              </div>
              <div className="mt-2 text-[12.5px] text-muted">{x.sub}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
