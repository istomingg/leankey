"use client";
/**
 * How a withdrawal works, in one composed panel: a four-step selector with a line that fills to
 * the current step, and one drawing of the two rings that changes with it. It advances on its own
 * while on screen and stops as soon as someone picks a step.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { INNER, OUTER, pathD, ring } from "@/lib/rosette";
import { isWithdrawal, useLatest } from "@/lib/live";

const STEPS = [
  { n: "01", title: "Intent", body: "The app writes down exactly what will happen: asset, amount, recipient, vault and key number. 193 bytes, signed as one." },
  { n: "02", title: "Hash signature", body: "Lean Key signs the intent once with a post-quantum one-time key, after simulating it first. That key never signs anything else." },
  { n: "03", title: "Wallet signature", body: "Your wallet signs the transaction with Ed25519, as it always does. Phantom, Solflare, Backpack, or the account inside Lean Key." },
  { n: "04", title: "Verify and rotate", body: "The program rebuilds the intent, checks both signatures, moves the funds and arms the next key. The used one is worthless." },
];
const AUTO_MS = 5200;

export function HowItWorks() {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const latest = useLatest((e) => isWithdrawal(e) && !!e.digits?.length);
  const outer = useMemo(() => ring({ ...OUTER, copies: 14 }, 480).map((p) => pathD(p, 400, 1)), []);
  const inner = useMemo(() => ring({ ...INNER, copies: 12 }, 380).map((p) => pathD(p, 400, 1)), []);

  useEffect(() => {
    if (!auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let t: ReturnType<typeof setInterval> | null = null;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting && !t) t = setInterval(() => setStep((s) => (s + 1) % STEPS.length), AUTO_MS);
      else if (!e?.isIntersecting && t) {
        clearInterval(t);
        t = null;
      }
    }, { threshold: 0.4 });
    io.observe(box.current!);
    return () => {
      io.disconnect();
      if (t) clearInterval(t);
    };
  }, [auto]);

  // the line between the step dots, measured: descriptions open and close
  const list = useRef<HTMLDivElement>(null);
  const dots = useRef<(HTMLSpanElement | null)[]>([]);
  const [line, setLine] = useState({ x: 0, top: 0, height: 0, fill: 0 });
  useEffect(() => {
    const measure = () => {
      const base = list.current?.getBoundingClientRect();
      const ds = dots.current.map((d) => d?.getBoundingClientRect());
      if (!base || ds.some((d) => !d)) return;
      const c = (r: DOMRect) => r.top + r.height / 2 - base.top;
      const top = c(ds[0]!);
      setLine({ x: ds[0]!.left + ds[0]!.width / 2 - base.left, top, height: c(ds[ds.length - 1]!) - top, fill: c(ds[step]!) - top });
    };
    measure();
    const t = setTimeout(measure, 560);
    const ro = new ResizeObserver(measure);
    if (list.current) ro.observe(list.current);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [step]);

  const pick = (i: number) => {
    setAuto(false);
    setStep(i);
  };

  // rings per step: apart and quiet → Key B lit → Key A lit → locked together
  const ax = [-78, -78, -34, 0][step]!;
  const bx = [78, 34, 78, 0][step]!;
  const aOn = step >= 2;
  const bOn = step >= 1;
  const digits = latest?.digits?.length === 26 ? latest.digits : null;

  return (
    <div ref={box} className="porcelain grid overflow-hidden lg:grid-cols-[1.12fr_1fr]">
      {/* the drawing */}
      <div className="ambient relative flex min-h-[380px] flex-col items-center justify-center border-b border-line p-6 lg:border-b-0 lg:border-r">
        <svg viewBox="-110 -10 620 420" className="h-auto w-full max-w-[540px]" aria-hidden="true">
          <defs>
            <linearGradient id="hw-a" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="var(--key-a-line)" />
              <stop offset="1" stopColor="var(--ice)" />
            </linearGradient>
            <linearGradient id="hw-b" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--key-b-line)" />
              <stop offset="1" stopColor="var(--key-a-line)" />
            </linearGradient>
          </defs>
          <g style={{ transform: `translate(${ax}px, 0px)`, transition: "transform 1.1s cubic-bezier(0.22,1,0.36,1)" }}>
            <g fill="none" stroke={aOn ? "url(#hw-a)" : "var(--line-strong)"} strokeWidth={0.65} style={{ opacity: aOn ? 1 : 0.6, transition: "opacity 0.7s" }}>
              {outer.map((d, i) => <path key={i} d={d} />)}
            </g>
          </g>
          <g style={{ transform: `translate(${bx}px, 0px)`, transition: "transform 1.1s cubic-bezier(0.22,1,0.36,1)" }}>
            <g fill="none" stroke={bOn ? "url(#hw-b)" : "var(--line-strong)"} strokeWidth={0.65} style={{ opacity: bOn ? 1 : 0.6, transition: "opacity 0.7s" }}>
              {inner.map((d, i) => <path key={i} d={d} />)}
            </g>
          </g>
          {/* step 01: the intent, a sealed slip between the rings */}
          <g style={{ opacity: step === 0 ? 1 : 0, transition: "opacity 0.6s" }}>
            <rect x={160} y={150} width={80} height={100} rx={8} fill="var(--surface)" stroke="var(--line-strong)" />
            {[0, 1, 2, 3, 4].map((i) => (
              <rect key={i} x={172} y={168 + i * 14} width={i === 4 ? 30 : 56 - (i % 2) * 14} height={4} rx={2} fill="var(--line-strong)" />
            ))}
            <text x={200} y={275} textAnchor="middle" className="mono" fontSize={11} fill="var(--muted)">193 bytes</text>
          </g>
          {/* step 04: the key counter */}
          <g style={{ opacity: step === 3 ? 1 : 0, transition: "opacity 0.6s 0.4s" }}>
            <text x={200} y={208} textAnchor="middle" className="mono" fontSize={14} fill="var(--ink)">#k → #k+1</text>
          </g>
        </svg>
        {/* step 02: the 26 hash chains of a real signature */}
        <div className={`absolute inset-x-6 bottom-5 transition-opacity duration-500 ${step === 1 ? "opacity-100" : "opacity-0"}`} aria-hidden={step !== 1}>
          {digits ? (
            <>
              <Chains digits={digits} />
              <div className="mt-1 text-center text-[11.5px] text-muted">The 26 hash chains of the latest {latest?.kind === "close-vault" ? "close" : "withdrawal"} on chain</div>
            </>
          ) : (
            <div className="text-center text-[11.5px] text-muted">26 SHA-256 chains, 624 bytes</div>
          )}
        </div>
      </div>

      {/* the steps */}
      <div ref={list} className="relative p-6 sm:p-8">
        <div className="pointer-events-none absolute w-px bg-line" style={{ left: line.x, top: line.top, height: line.height }} aria-hidden="true">
          <div className="w-px bg-[linear-gradient(180deg,var(--key-a-line),var(--key-b-line))] transition-[height] duration-700 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)]" style={{ height: line.fill }} />
        </div>
        <ol className="relative space-y-1">
          {STEPS.map((s, i) => {
            const on = i === step;
            return (
              <li key={s.n}>
                <button type="button" onClick={() => pick(i)} aria-current={on ? "step" : undefined} className={`group flex w-full gap-4 rounded-[14px] p-3 text-left transition-colors duration-300 ${on ? "bg-surface-2/70" : "hover:bg-surface-2/40"}`}>
                  <span ref={(el) => { dots.current[i] = el; }} className={`mono relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border text-[11px] transition-all duration-500 ${i <= step ? "border-transparent bg-ink text-on-ink" : "border-line-strong bg-surface text-muted"}`}>{s.n}</span>
                  <span className="min-w-0 pt-1">
                    <span className={`block text-[17px] font-semibold tracking-[-0.01em] transition-colors ${on ? "text-ink" : "text-muted group-hover:text-ink"}`}>{s.title}</span>
                    <span className={`grid transition-[grid-template-rows,opacity] duration-500 ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
                      <span className="overflow-hidden">
                        <span className="block pt-1.5 text-[14.5px] leading-relaxed text-muted">{s.body}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function Chains(p: { digits: number[] }) {
  const H = 34;
  return (
    <svg viewBox={`0 0 ${26 * 10 + 6} ${H + 8}`} className="mx-auto w-full max-w-[420px]" role="img" aria-label="Signature digits">
      {p.digits.map((d, i) => {
        const cx = 3 + i * 10 + (i >= 24 ? 6 : 0);
        const y = 4 + H - (d / 255) * H;
        return (
          <g key={i}>
            <line x1={cx} x2={cx} y1={4} y2={4 + H} stroke="var(--line-strong)" strokeWidth={0.5} />
            <circle cx={cx} cy={y} r={1.7} fill={i >= 24 ? "var(--key-a-line)" : "var(--key-b-line)"} />
          </g>
        );
      })}
    </svg>
  );
}
