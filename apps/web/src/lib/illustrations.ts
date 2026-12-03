/**
 * Small guilloché pieces for illustrations, from the same generator as the hero rings: SVG path
 * strings, so they render on the server and cost nothing at runtime.
 */
import { ringCopy, type RingSpec } from "./rosette";

/** One ring as `copies` path strings, centred at (cx, cy) in a box of `size`, radius scaled by `scale`. */
export function ringPaths(spec: RingSpec, o: { size: number; cx?: number; cy?: number; scale?: number; samples?: number }): string[] {
  const { size } = o;
  const cx = o.cx ?? size / 2;
  const cy = o.cy ?? size / 2;
  const s = (o.scale ?? 1) * (size / 2);
  const out: string[] = [];
  for (let c = 0; c < spec.copies; c++) {
    const pts = ringCopy(spec, c, o.samples ?? 360);
    let d = "";
    pts.forEach(([x, y], i) => (d += `${i ? "L" : "M"}${(cx + x * s).toFixed(1)} ${(cy + y * s).toFixed(1)}`));
    out.push(d + "Z");
  }
  return out;
}

/** A keyhole centred at (x, y), height about 9 × u. */
export function keyholePath(x: number, y: number, u: number): string {
  const r = 2.6 * u;
  const cy = y - 1.6 * u;
  return `M${x - r} ${cy}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z M${x - 1.4 * u} ${y} L${x + 1.4 * u} ${y} L${x + 2.2 * u} ${y + 5.4 * u} L${x - 2.2 * u} ${y + 5.4 * u}Z`;
}

export const BAND: RingSpec = { r: 0.7, a: 0.07, k: 18, copies: 12, a2: 0.035, k2: 3 };
