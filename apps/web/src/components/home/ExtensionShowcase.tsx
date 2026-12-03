"use client";
/**
 * The extension in use: a browser window, the Lean Key icon, the approval it shows, both
 * signatures, the result. It replays the latest real withdrawal on this network (amount, key,
 * compute units, signature) and says so; it is never a live request.
 */
import { useEffect, useRef, useState } from "react";
import { isWithdrawal, useLatest } from "@/lib/live";
import { explorerTx } from "@/lib/format";
import type { LiveEvent } from "@/lib/live";
import { Mark } from "../Brand";

// stage times in ms within one loop
const T = [0, 900, 1900, 3500, 5100, 5700, 8100, 11000, 12200];

export function ExtensionShowcase(p: { network: string; host: string }) {
  const e = useLatest((x) => isWithdrawal(x) && x.kind === "withdraw-sol");
  const [stage, setStage] = useState(0);
  const [reduce, setReduce] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const win = useRef<HTMLDivElement>(null);

  useEffect(() => setReduce(matchMedia("(prefers-reduced-motion: reduce)").matches), []);

  // the loop runs only while the window is on screen
  // without a real withdrawal on this network yet, the flow still plays with blank values
  useEffect(() => {
    if (reduce) {
      setStage(3);
      return;
    }
    let timers: ReturnType<typeof setTimeout>[] = [];
    let running = false;
    const loop = () => {
      timers.forEach(clearTimeout);
      timers = T.map((t, i) => setTimeout(() => (i === T.length - 1 ? loop() : setStage(i)), t));
    };
    const io = new IntersectionObserver(([x]) => {
      if (x?.isIntersecting && !running) {
        running = true;
        loop();
      } else if (!x?.isIntersecting && running) {
        running = false;
        timers.forEach(clearTimeout);
        setStage(0);
      }
    }, { threshold: 0.35 });
    io.observe(box.current!);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, [e, reduce]);

  // a little perspective that follows the cursor
  useEffect(() => {
    if (reduce) return;
    const el = box.current!;
    let raf = 0;
    const cur = { x: 0, y: 0 };
    const tgt = { x: 0, y: 0 };
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tgt.x = Math.max(-1, Math.min(1, (ev.clientX - r.left - r.width / 2) / (r.width / 2)));
      tgt.y = Math.max(-1, Math.min(1, (ev.clientY - r.top - r.height / 2) / (r.height / 2)));
      if (!raf) raf = requestAnimationFrame(step);
    };
    const leave = () => {
      tgt.x = 0;
      tgt.y = 0;
      if (!raf) raf = requestAnimationFrame(step);
    };
    const step = () => {
      cur.x += (tgt.x - cur.x) * 0.08;
      cur.y += (tgt.y - cur.y) * 0.08;
      if (win.current) win.current.style.transform = `rotateX(${(4 - cur.y * 3).toFixed(2)}deg) rotateY(${(-6 + cur.x * 4).toFixed(2)}deg)`;
      raf = Math.abs(tgt.x - cur.x) + Math.abs(tgt.y - cur.y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(raf);
    };
  }, [reduce]);

  const k = e?.keyIndex ? BigInt(e.keyIndex) : 0n;
  const amount = e?.amount ? (Number(BigInt(e.amount)) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 9 }) : "";
  const short = (a?: string) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : "—");
  const open = stage >= 2 && stage <= 6;

  return (
    <div ref={box} className="relative [perspective:1600px]">
      <div className="pointer-events-none absolute -inset-x-10 -inset-y-12 bg-[radial-gradient(50%_55%_at_55%_45%,color-mix(in_srgb,var(--key-b-line)_16%,transparent),transparent_70%),radial-gradient(40%_40%_at_30%_70%,color-mix(in_srgb,var(--ice)_22%,transparent),transparent_70%)]" aria-hidden="true" />
      <div
        ref={win}
        className="glass relative mx-auto w-full max-w-[760px] overflow-hidden rounded-[16px] [transform:rotateX(4deg)_rotateY(-6deg)]"
        aria-hidden="true"
      >
        {/* toolbar */}
        <div className="flex h-11 items-center gap-3 border-b border-line bg-surface/80 px-4">
          <div className="flex gap-1.5">
            {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
              <span key={c} className="size-[11px] rounded-full" style={{ background: c, opacity: 0.85 }} />
            ))}
          </div>
          <div className="ml-2 hidden gap-2 text-muted sm:flex">
            <Chevron left />
            <Chevron />
          </div>
          <div className="mx-auto flex h-7 min-w-0 max-w-[340px] flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-surface-2/80 px-3 text-[12px] text-muted">
            <Lock />
            <span className="truncate">{p.host}/app</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Puzzle />
            <span className={`relative flex size-7 items-center justify-center rounded-[8px] transition-all duration-500 ${stage >= 1 && stage <= 6 ? "bg-key-a-line/12 shadow-[0_0_0_3px_color-mix(in_srgb,var(--key-a-line)_18%,transparent)]" : ""}`}>
              <Mark size={18} />
            </span>
          </div>
        </div>
        {/* the page behind: the site's /app, as shapes only */}
        <div className="relative grid h-[400px] grid-cols-[1fr] gap-4 bg-bg/60 p-6 sm:h-[430px] sm:grid-cols-[1.3fr_1fr]">
          <div className="space-y-3">
            <div className="h-3 w-24 rounded-full bg-line-strong/60" />
            <div className="h-9 w-48 rounded-[8px] bg-line-strong/40" />
            <div className="h-2.5 w-64 max-w-full rounded-full bg-line/90" />
            <div className="mt-6 rounded-[12px] border border-line bg-surface/70 p-4">
              <div className="h-2.5 w-20 rounded-full bg-line-strong/60" />
              <div className="mt-3 h-8 rounded-[8px] border border-line bg-bg/70" />
              <div className="mt-3 h-8 rounded-[8px] border border-line bg-bg/70" />
              <div className={`mt-4 h-8 w-28 rounded-[8px] transition-colors duration-500 ${stage === 1 ? "bg-key-a-line" : "bg-ink/85"}`} />
            </div>
          </div>
          <div className="hidden space-y-3 sm:block">
            <div className="h-24 rounded-[12px] border border-line bg-surface/60" />
            <div className="h-2.5 w-32 rounded-full bg-line/90" />
            <div className="h-2.5 w-24 rounded-full bg-line/90" />
          </div>

          {/* the Lean Key approval */}
          <div
            className={`absolute right-3 top-2 w-[min(330px,calc(100%-24px))] origin-top-right rounded-[14px] border border-line bg-surface shadow-[var(--shadow-2)] transition-[opacity,transform] duration-500 [transition-timing-function:cubic-bezier(0.22,1.2,0.36,1)] ${open ? "opacity-100 [transform:none]" : "pointer-events-none opacity-0 [transform:translateY(-6px)_scale(0.96)]"}`}
          >
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <Mark size={16} />
              <span className="display text-[14px]">Lean Key</span>
              <span className="mono ml-auto rounded-full border border-key-a-line/40 px-1.5 py-px text-[9px] uppercase tracking-[0.12em] text-key-a">{p.network}</span>
            </div>
            {stage < 5 ? (
              <div className="p-4">
                <div className="text-[10.5px] text-muted">Request from {p.host}</div>
                <div className="display mt-1 text-[17px]">Sign with one-time key #{k.toString()}</div>
                <dl className="mt-3 space-y-1.5 rounded-[10px] border border-key-b-line/30 p-3 text-[11.5px]">
                  <Row k="Action" v="Withdraw SOL" />
                  <Row k="Amount" v={amount ? `${amount} SOL` : "—"} />
                  <Row k="To" v={short(e?.destination)} mono />
                  <Row k="Vault" v={short(e?.vault)} mono />
                  <Row k="Key" v={`#${k} → #${k + 1n}`} />
                </dl>
                <div className="mt-2.5 rounded-[10px] border border-line p-2.5 text-[11.5px]">
                  {stage >= 3 ? <span className="text-key-b">✓ Every check except the hash signature passes.</span> : <span className="text-muted">Simulating with a placeholder signature…</span>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <span className="flex h-8 items-center justify-center rounded-[8px] border border-line text-[12px]">Reject</span>
                  <span className={`flex h-8 items-center justify-center rounded-[8px] bg-ink text-[12px] text-on-ink transition-transform duration-200 ${stage === 4 ? "scale-95 bg-key-a-line" : ""}`}>Approve</span>
                </div>
              </div>
            ) : (
              <div className="p-4">
                <div className="text-[10.5px] text-muted">Two signatures</div>
                <ol className="relative mt-3 space-y-3">
                  <span className="absolute left-[13px] top-7 h-[calc(100%-44px)] w-px bg-line-strong" />
                  <SigStep on={stage >= 5} delay={0} tone="b" title={`Key B · one-time key #${k}`} sub="WOTS+ hash signature, 624 bytes" />
                  <SigStep on={stage >= 5} delay={900} tone="a" title="Key A · your wallet" sub="Ed25519 transaction signature" />
                </ol>
                <div className={`mt-4 rounded-[10px] border p-3 text-[11.5px] transition-all duration-500 ${stage >= 6 ? "border-key-a-line/40 bg-key-a-line/6 opacity-100" : "border-line opacity-40"}`}>
                  {stage >= 6 ? (
                    <>
                      <span className="font-medium text-key-a">Sent</span> · key #{k.toString()} → #{(k + 1n).toString()}
                      {e?.computeUnits ? <span className="text-muted"> · {e.computeUnits.toLocaleString("en-US")} CU</span> : null}
                    </>
                  ) : (
                    <span className="text-muted">Sending…</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="relative mt-6 text-center text-[12.5px] text-muted">{explainTx(e, p.network)}</p>
    </div>
  );
}

function explainTx(e: LiveEvent | null, network: string) {
  if (!e) return <>No withdrawal on {network} yet, so the values are blank. The demo replays the first real one when it lands.</>;
  return (
    <>
      A replay of a real {network} withdrawal,{" "}
      <a className="draw text-ink" href={explorerTx(e.signature, network)} target="_blank" rel="noreferrer">
        {e.signature.slice(0, 6)}…
      </a>
      , with its amount, key and compute units. Not a live request.
    </>
  );
}

function Row(p: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{p.k}</dt>
      <dd className={p.mono ? "mono text-[10.5px]" : ""}>{p.v}</dd>
    </div>
  );
}

function SigStep(p: { on: boolean; delay: number; tone: "a" | "b"; title: string; sub: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!p.on) return setDone(false);
    const t = setTimeout(() => setDone(true), p.delay + 500);
    return () => clearTimeout(t);
  }, [p.on, p.delay]);
  const c = `var(--key-${p.tone}-line)`;
  return (
    <li className="relative flex items-start gap-3">
      <span className="relative z-10 flex size-[27px] shrink-0 items-center justify-center rounded-full border bg-surface transition-colors duration-500" style={{ borderColor: c, background: done ? c : undefined }}>
        <svg viewBox="0 0 16 16" width="13" height="13" className={`transition-opacity duration-300 ${done ? "opacity-100" : "opacity-0"}`}>
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {!done && <span className="absolute inset-[6px] animate-pulse rounded-full" style={{ background: c, opacity: 0.35 }} />}
      </span>
      <span>
        <span className="block text-[12.5px] font-medium">{p.title}</span>
        <span className="block text-[11px] text-muted">{p.sub}</span>
      </span>
    </li>
  );
}

function Chevron(p: { left?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style={p.left ? undefined : { rotate: "180deg" }}>
      <path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function Lock() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="currentColor" opacity="0.7" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function Puzzle() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" className="text-muted">
      <path d="M8 3.5a1.75 1.75 0 0 1 3.5 0V5H15v3.5h-1.5a1.75 1.75 0 0 0 0 3.5H15V16H5v-3.5h1.5a1.75 1.75 0 0 0 0-3.5H5V5h3z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}
