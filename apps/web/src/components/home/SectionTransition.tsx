"use client";
/** Two waves, Key A and Key B, crossing as they draw in: the divider between major sections. */
import { useEffect, useRef, useState } from "react";

function wave(phase: number, amp: number, w: number, h: number, periods: number) {
  let d = "";
  for (let i = 0; i <= 240; i++) {
    const x = (i / 240) * w;
    const y = h / 2 + amp * Math.sin((i / 240) * Math.PI * 2 * periods + phase);
    d += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(2)}`;
  }
  return d;
}

export function SectionTransition(p: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setOn(true);
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && setOn(true), { threshold: 0.6 });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  const W = 1200;
  const H = 28;
  const style = (delay: number) => ({ strokeDasharray: 1400, strokeDashoffset: on ? 0 : 1400, transition: `stroke-dashoffset 2.4s cubic-bezier(0.22,1,0.36,1) ${delay}s` });
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`block h-7 w-full ${p.className ?? ""}`} aria-hidden="true">
      <defs>
        <linearGradient id="st-fade" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.2" stopColor="#fff" stopOpacity="1" />
          <stop offset="0.8" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="st-mask">
          <rect width={W} height={H} fill="url(#st-fade)" />
        </mask>
      </defs>
      <g mask="url(#st-mask)" fill="none" strokeWidth={1} vectorEffect="non-scaling-stroke">
        <path d={wave(0, 9, W, H, 3)} stroke="var(--key-a-line)" style={style(0)} vectorEffect="non-scaling-stroke" opacity={0.7} pathLength={1400} />
        <path d={wave(Math.PI, 9, W, H, 3)} stroke="var(--key-b-line)" style={style(0.25)} vectorEffect="non-scaling-stroke" opacity={0.7} pathLength={1400} />
      </g>
    </svg>
  );
}
