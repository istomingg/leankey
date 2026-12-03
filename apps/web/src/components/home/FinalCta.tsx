"use client";
/** The close: two rings drift together, lock, and show their two keyholes. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BAND, keyholePath, ringPaths } from "@/lib/illustrations";

export function FinalCta(p: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  const a = useMemo(() => ringPaths({ ...BAND, copies: 16 }, { size: 2, cx: 0, cy: 0, scale: 150, samples: 420 }), []);
  const b = useMemo(() => ringPaths({ ...BAND, copies: 16, k: 14, k2: 4 }, { size: 2, cx: 0, cy: 0, scale: 150, samples: 420 }), []);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setOn(true);
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) setOn(true);
      else if (e && e.intersectionRatio === 0) setOn(false);
    }, { threshold: [0, 0.4] });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  // apart → interlocked, like the mark: centres at ± 0.52 r
  const r = 105;
  const ax = on ? -r * 0.52 : -230;
  const bx = on ? r * 0.52 : 230;
  const ease = "transform 2.6s cubic-bezier(0.22, 1, 0.36, 1)";
  return (
    <div ref={ref} data-paused={on ? undefined : ""} className="relative overflow-hidden rounded-[28px] border border-line bg-[radial-gradient(70%_80%_at_50%_30%,color-mix(in_srgb,var(--key-b-line)_14%,transparent),transparent_70%),radial-gradient(50%_60%_at_50%_70%,color-mix(in_srgb,var(--ice)_20%,transparent),transparent_70%)] px-6 pb-14 pt-6 text-center sm:px-10">
      <svg viewBox="-320 -170 640 340" className="mx-auto h-auto w-full max-w-[620px]" aria-hidden="true">
        <defs>
          <linearGradient id="fc-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--key-a-line)" />
            <stop offset="1" stopColor="var(--ice)" />
          </linearGradient>
          <linearGradient id="fc-b" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--key-b-line)" />
            <stop offset="1" stopColor="var(--key-a-line)" />
          </linearGradient>
          <radialGradient id="fc-glow">
            <stop offset="0" stopColor="var(--ice)" stopOpacity="0.55" />
            <stop offset="1" stopColor="var(--ice)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="0" cy="0" rx="70" ry="120" fill="url(#fc-glow)" style={{ opacity: on ? 1 : 0, transition: "opacity 1.6s 1.4s" }} />
        <g style={{ transform: `translateX(${ax}px)`, transition: ease }}>
          <g className="fc-spin" fill="none" stroke="url(#fc-a)" strokeWidth={0.7}>
            {a.map((d, i) => <path key={i} d={d} />)}
          </g>
          <path d={keyholePath(0, 0, 3.6)} fill="var(--ink)" style={{ opacity: on ? 1 : 0, transition: "opacity 1s 1.8s" }} />
        </g>
        <g style={{ transform: `translateX(${bx}px)`, transition: ease }}>
          <g className="fc-spin-rev" fill="none" stroke="url(#fc-b)" strokeWidth={0.7}>
            {b.map((d, i) => <path key={i} d={d} />)}
          </g>
          <path d={keyholePath(0, 0, 3.6)} fill="var(--ink)" style={{ opacity: on ? 1 : 0, transition: "opacity 1s 2s" }} />
        </g>
      </svg>
      <div className="relative -mt-2">{p.children}</div>
    </div>
  );
}
