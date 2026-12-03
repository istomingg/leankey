"use client";
/**
 * The two rings: a guilloché band for Key A outside, one for Key B inside, each on its own canvas
 * so they lean towards the cursor independently. Strokes carry a blue-violet gradient; a fixed
 * light tints whatever part of the mesh turns under it; a faint second pass, a hair out of
 * register, makes the optical interference. Every so often (and on every real withdrawal, or when
 * the cursor reaches the keyholes) both rings flatten and lock into register around the two keys.
 * Paused off screen; static with prefers-reduced-motion.
 */
import { useEffect, useRef } from "react";
import { INNER, MID, OUTER, hypotrochoid, keyholesSvg, pathLength, ring, type Pt, type RingSpec } from "@/lib/rosette";
import { isWithdrawal, onLive } from "@/lib/live";

const A: RingSpec = { ...OUTER, copies: 22 };
const B: RingSpec = { ...INNER, copies: 16 };
const DRAW_MS = 2400;
const SPEED_A = (Math.PI * 2) / 240;
const SPEED_B = -(Math.PI * 2) / 170;
const ALIGN_EVERY = 17_000;
const ALIGN_HOLD = 3_400;

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

function toPath(pts: Pt[], half: number) {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(half + x * half, half + y * half) : p.moveTo(half + x * half, half + y * half)));
  p.closePath();
  return p;
}

interface Layer {
  ctx: CanvasRenderingContext2D;
  paths: { path: Path2D; len: number }[];
  img: HTMLCanvasElement | null;
  stroke: CanvasGradient | string;
  light: CanvasGradient | null;
  shade: CanvasGradient | null;
}

export function AnimatedRings(p: { className?: string; label?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canA = useRef<HTMLCanvasElement>(null);
  const canB = useRef<HTMLCanvasElement>(null);
  const canMid = useRef<HTMLCanvasElement>(null);
  const tiltA = useRef<HTMLDivElement>(null);
  const tiltB = useRef<HTMLDivElement>(null);
  const tiltMid = useRef<HTMLDivElement>(null);
  const keys = useRef<HTMLDivElement>(null);
  const halo = useRef<HTMLDivElement>(null);
  const alignAt = useRef(0);

  useEffect(
    () =>
      onLive((e) => {
        if (isWithdrawal(e) && !e.replay) alignAt.current = performance.now();
      }),
    [],
  );

  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const aPts = ring(A, 1400);
    const bPts = ring(B, 1000);
    const midPts = hypotrochoid(MID.R, MID.r, MID.d, 2600);
    let size = 0;
    let dpr = 1;
    let la: Layer;
    let lb: Layer;
    let raf = 0;
    let visible = true;
    const start = performance.now();
    let last = start;
    let angA = 0;
    let angB = 0;
    // tilt state: current and target, in [-1, 1]
    const cur = { x: 0, y: 0, al: 0 };
    const target = { x: 0, y: 0 };
    let pointerAt = 0;
    let nextAlign = start + ALIGN_EVERY * 0.6;

    function makeLayer(canvas: HTMLCanvasElement, pts: Pt[][], stops: string[], width: number): Layer {
      canvas.width = canvas.height = Math.round(size * dpr);
      canvas.style.width = canvas.style.height = `${size}px`;
      const ctx = canvas.getContext("2d")!;
      const half = size / 2;
      const paths = pts.map((x) => ({ path: toPath(x, half), len: pathLength(x) * half }));
      const grad = (c: CanvasRenderingContext2D) => {
        if (!("createConicGradient" in c)) return stops[0]!;
        const g = c.createConicGradient(-Math.PI / 2, half, half);
        stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
        return g;
      };
      const off = document.createElement("canvas");
      off.width = off.height = Math.round(size * dpr);
      const o = off.getContext("2d")!;
      o.scale(dpr, dpr);
      o.lineWidth = width;
      o.strokeStyle = grad(o);
      for (const x of paths) o.stroke(x.path);
      // a fixed light: a soft highlight where it falls, deeper blue across from it
      const light = ctx.createRadialGradient(size * 0.27, size * 0.2, 0, size * 0.27, size * 0.2, size * 0.62);
      light.addColorStop(0, hexA(css("--ice"), 0.4));
      light.addColorStop(1, hexA(css("--ice"), 0));
      const shade = ctx.createRadialGradient(size * 0.8, size * 0.86, 0, size * 0.8, size * 0.86, size * 0.55);
      shade.addColorStop(0, hexA("#00008c", 0.35));
      shade.addColorStop(1, hexA("#00008c", 0));
      return { ctx, paths, img: off, stroke: grad(ctx), light, shade };
    }

    let alive = true;
    function setup() {
      if (!alive || !wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      size = Math.max(200, Math.round(r.width));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = size > 420 ? 0.62 : 0.5;
      // both rings in the brand blue (#0000FF), Key B a touch lighter so the two stay apart
      const ka = css("--key-a-line");
      const kb = css("--key-b-line");
      la = makeLayer(canA.current!, aPts, [ka, mix(ka, kb, 0.25), ka, mix(ka, kb, 0.15), ka], w);
      lb = makeLayer(canB.current!, bPts, [mix(ka, kb, 0.5), kb, mix(ka, kb, 0.35), kb, mix(ka, kb, 0.5)], w);
      const m = canMid.current!;
      m.width = m.height = Math.round(size * dpr);
      m.style.width = m.style.height = `${size}px`;
      const mc = m.getContext("2d")!;
      mc.setTransform(dpr, 0, 0, dpr, 0, 0);
      mc.clearRect(0, 0, size, size);
      mc.strokeStyle = hexA(css("--key-a-line"), 0.45);
      mc.lineWidth = 0.5;
      mc.stroke(toPath(midPts, size / 2));
    }

    function lightUp(l: Layer) {
      const c = l.ctx;
      c.globalCompositeOperation = "source-atop";
      if (l.light) {
        c.fillStyle = l.light;
        c.fillRect(0, 0, size, size);
      }
      if (l.shade) {
        c.fillStyle = l.shade;
        c.fillRect(0, 0, size, size);
      }
      c.globalCompositeOperation = "source-over";
    }

    function drawIn(l: Layer, t: number, delay: number) {
      const c = l.ctx;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size, size);
      c.lineWidth = size > 420 ? 0.62 : 0.5;
      c.strokeStyle = l.stroke;
      l.paths.forEach((x, i) => {
        const local = Math.min(1, Math.max(0, (t - delay - (i / l.paths.length) * 0.3) / 0.6));
        const eased = 1 - Math.pow(1 - local, 3);
        c.setLineDash([x.len * eased, x.len]);
        c.stroke(x.path);
      });
      c.setLineDash([]);
      lightUp(l);
    }

    function draw(l: Layer, angle: number, ghost: number) {
      const c = l.ctx;
      const half = size / 2;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size, size);
      for (const [ang, alpha] of [
        [angle, 1],
        [angle + ghost, 0.34],
      ] as const) {
        if (alpha < 1 && reduce) continue;
        c.save();
        c.globalAlpha = alpha;
        c.translate(half, half);
        c.rotate(ang);
        c.drawImage(l.img!, -half, -half, size, size);
        c.restore();
      }
      lightUp(l);
    }

    function applyTilt() {
      if (!alive || !tiltA.current || !tiltB.current || !tiltMid.current || !keys.current || !halo.current) return;
      const k = 1 - cur.al;
      const x = cur.x * k;
      const y = cur.y * k;
      tiltA.current.style.transform = `rotateX(${(-y * 9).toFixed(3)}deg) rotateY(${(x * 9).toFixed(3)}deg)`;
      tiltB.current.style.transform = `translateZ(28px) rotateX(${(-y * 15).toFixed(3)}deg) rotateY(${(x * 15).toFixed(3)}deg)`;
      tiltMid.current.style.transform = `translateZ(12px) rotateX(${(-y * 12).toFixed(3)}deg) rotateY(${(x * 12).toFixed(3)}deg)`;
      keys.current.style.transform = `translate3d(${(x * 7).toFixed(2)}px, ${(y * 7).toFixed(2)}px, 46px) scale(${(1 + cur.al * 0.035).toFixed(4)})`;
      halo.current.style.opacity = String(Math.min(1, 0.15 + cur.al * 0.85));
    }

    function frame(now: number) {
      raf = 0;
      if (!alive) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - start) / DRAW_MS;
      if (t < 1 && !reduce) {
        drawIn(la, t, 0);
        drawIn(lb, t, 0.12);
        applyTilt();
        if (visible) raf = requestAnimationFrame(frame);
        return;
      }
      // alignment: periodic, on a real withdrawal, or while the cursor is on the keyholes
      if (now > nextAlign) {
        alignAt.current = now;
        nextAlign = now + ALIGN_EVERY;
      }
      const aligning = alignAt.current > 0 && now - alignAt.current < ALIGN_HOLD;
      cur.al += ((aligning ? 1 : 0) - cur.al) * Math.min(1, dt * 2.6);
      if (aligning) {
        const k = Math.min(1, dt * 2.4);
        const pa = (Math.PI * 2) / A.k2;
        const pb = (Math.PI * 2) / B.k2;
        angA += (Math.round(angA / pa) * pa - angA) * k;
        angB += (Math.round(angB / pb) * pb - angB) * k;
      } else {
        angA += SPEED_A * dt * (1 - cur.al);
        angB += SPEED_B * dt * (1 - cur.al);
      }
      // the cursor leads; without one the rings drift on a slow Lissajous path
      const idle = now - pointerAt > 2500;
      const sec = now / 1000;
      const tx = idle ? Math.sin(sec * 0.21) * 0.45 : target.x;
      const ty = idle ? Math.cos(sec * 0.17) * 0.35 : target.y;
      cur.x += (tx - cur.x) * Math.min(1, dt * 3.5);
      cur.y += (ty - cur.y) * Math.min(1, dt * 3.5);
      const ghost = 0.006 + 0.006 * Math.sin(sec * 0.5);
      draw(la, angA, ghost * (1 - cur.al));
      draw(lb, angB, -ghost * 1.3 * (1 - cur.al));
      applyTilt();
      if (visible && !document.hidden) raf = requestAnimationFrame(frame);
    }

    function kick() {
      if (alive && !raf && visible && !document.hidden && !reduce) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    }

    function still() {
      draw(la, 0, 0);
      draw(lb, 0, 0);
      cur.al = 0;
      applyTilt();
    }

    setup();
    if (reduce) still();
    else raf = requestAnimationFrame(frame);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !wrap.current) return;
      const r = wrap.current.getBoundingClientRect();
      const nx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const ny = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      target.x = Math.max(-1, Math.min(1, nx * 0.8));
      target.y = Math.max(-1, Math.min(1, ny * 0.8));
      pointerAt = performance.now();
      // on the keyholes: lock the rings
      if (Math.hypot(nx, ny) < 0.22 && performance.now() - alignAt.current > ALIGN_HOLD - 400) alignAt.current = performance.now();
    };
    if (!reduce) window.addEventListener("pointermove", onMove, { passive: true });

    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible) kick();
    });
    io.observe(wrap.current!);
    const ro = new ResizeObserver(() => {
      setup();
      if (reduce) still();
      else kick();
    });
    ro.observe(wrap.current!);
    const mo = new MutationObserver(() => {
      setup();
      if (reduce) still();
      else kick();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const vis = () => kick();
    document.addEventListener("visibilitychange", vis);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      io.disconnect();
      ro.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);

  return (
    <div ref={wrap} className={`relative mx-auto aspect-square w-full [perspective:1100px] ${p.className ?? ""}`} role="img" aria-label={p.label ?? "Two engraved rings, Key A outside and Key B inside, around two keyholes"}>
      <div className="pointer-events-none absolute inset-[6%] rounded-full bg-[radial-gradient(circle_at_50%_50%,color-mix(in_srgb,var(--key-b-line)_10%,transparent),transparent_68%)]" aria-hidden="true" />
      <div className="absolute inset-0 [transform-style:preserve-3d]">
        <div ref={tiltMid} className="absolute inset-0 will-change-transform">
          <canvas ref={canMid} className="absolute inset-0 opacity-70" />
        </div>
        <div ref={tiltA} className="absolute inset-0 will-change-transform">
          <canvas ref={canA} className="absolute inset-0" />
        </div>
        <div ref={tiltB} className="absolute inset-0 will-change-transform">
          <canvas ref={canB} className="absolute inset-0" />
        </div>
        <div ref={halo} className="pointer-events-none absolute inset-[34%] rounded-full opacity-0 blur-[2px] bg-[radial-gradient(circle,color-mix(in_srgb,var(--ice)_55%,transparent)_0%,color-mix(in_srgb,var(--key-b-line)_18%,transparent)_45%,transparent_70%)]" aria-hidden="true" />
        <div ref={keys} className="pointer-events-none absolute inset-0 will-change-transform" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 100 100" class="h-full w-full">${keyholesSvg(100, "var(--ink)")}</svg>` }} />
      </div>
    </div>
  );
}

/** "#rgb" or "#rrggbb" → 0xrrggbb. The CSS build shortens #0000ff to #00f, so both forms arrive here. */
function hexInt(hex: string) {
  const h = hex.trim().replace("#", "");
  return parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
}

/** "#rrggbb" + alpha → rgba(). */
function hexA(hex: string, a: number) {
  const n = hexInt(hex);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Mix two "#rrggbb" colours. */
function mix(a: string, b: string, t: number) {
  const pa = hexInt(a);
  const pb = hexInt(b);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0")}`;
}
