/**
 * The guilloché rosette, one generator for everything: the hero (Canvas2D), the logo, the favicon
 * and the OG image. Each ring is a family of rotated sinusoidal circles, the way a guilloché lathe
 * engraves a banknote border; the outer ring is Key A (Ed25519), the inner ring Key B (WOTS+).
 * Coordinates are in a unit square centred on 0,0 (radius 1 = the edge).
 */

export interface RingSpec {
  /** Mean radius. */
  r: number;
  /** Amplitude of the wave. */
  a: number;
  /** Waves around the circle. */
  k: number;
  /** How many rotated copies weave the band. */
  copies: number;
  /** A slow second wave that makes the band breathe in and out. */
  a2: number;
  k2: number;
}

export const OUTER: RingSpec = { r: 0.75, a: 0.075, k: 24, copies: 16, a2: 0.04, k2: 4 };
export const INNER: RingSpec = { r: 0.44, a: 0.07, k: 15, copies: 12, a2: 0.035, k2: 3 };
/** A fine hypotrochoid between the rings, half Key A, half Key B: where the two keys meet. */
export const MID = { R: 0.6, r: 0.6 / 11 * 3, d: 0.05 };

export type Pt = [number, number];

export function ringCopy(s: RingSpec, copy: number, samples = 1200): Pt[] {
  // copies spread over a whole wave: the crossings weave the band
  const phase = (copy / s.copies) * Math.PI * 2;
  const pts: Pt[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * Math.PI * 2;
    const rr = s.r + s.a * Math.sin(s.k * t + phase) + s.a2 * Math.sin(s.k2 * t) * Math.cos(phase);
    pts.push([rr * Math.cos(t), rr * Math.sin(t)]);
  }
  return pts;
}

export function ring(s: RingSpec, samples = 1200): Pt[][] {
  return Array.from({ length: s.copies }, (_, c) => ringCopy(s, c, samples));
}

/** Hypotrochoid x = (R−r)cos t + d cos((R−r)t/r), y = (R−r)sin t − d sin((R−r)t/r). */
export function hypotrochoid(R: number, r: number, d: number, samples = 2400): Pt[] {
  // closes after lcm-related turns: for r = 3R/11 the curve closes after 3 turns
  const turns = 3;
  const pts: Pt[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * Math.PI * 2 * turns;
    pts.push([(R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t), (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t)]);
  }
  return pts;
}

export function pathD(pts: Pt[], size: number, precision = 2): string {
  const h = size / 2;
  let d = "";
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]!;
    d += `${i ? "L" : "M"}${(h + x * h).toFixed(precision)} ${(h + y * h).toFixed(precision)}`;
  }
  return d + "Z";
}

export function pathLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return l;
}

/** A complete static rosette as an SVG string (favicon, OG image, places without canvas). */
export function rosetteSvg(o: { size: number; keyA: string; keyB: string; stroke?: number; background?: string; samples?: number; keyholes?: string }): string {
  const sw = o.stroke ?? o.size / 900;
  const samples = o.samples ?? 900;
  const outer = ring(OUTER, samples).map((p) => `<path d="${pathD(p, o.size)}" stroke="${o.keyA}"/>`).join("");
  const inner = ring(INNER, samples).map((p) => `<path d="${pathD(p, o.size)}" stroke="${o.keyB}"/>`).join("");
  const keyholes = o.keyholes ? keyholesSvg(o.size, o.keyholes) : "";
  const bg = o.background ? `<rect width="${o.size}" height="${o.size}" fill="${o.background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${o.size} ${o.size}" width="${o.size}" height="${o.size}">${bg}<g fill="none" stroke-width="${sw}">${outer}${inner}</g>${keyholes}</svg>`;
}

/** Two keyholes side by side at the centre: one per key. */
export function keyholesSvg(size: number, color: string): string {
  const c = size / 2;
  const s = size / 100;
  const hole = (x: number) =>
    `<circle cx="${x}" cy="${c - 1.6 * s}" r="${2.6 * s}" fill="${color}"/><path d="M${x - 1.4 * s} ${c} L${x + 1.4 * s} ${c} L${x + 2.2 * s} ${c + 5.4 * s} L${x - 2.2 * s} ${c + 5.4 * s} Z" fill="${color}"/>`;
  return hole(c - 4.2 * s) + hole(c + 4.2 * s);
}

/** The logo: two interlocked rings. */
export function markSvg(size: number, keyA: string, keyB: string, stroke = size / 11): string {
  const r = size * 0.27;
  const cy = size / 2;
  const ax = size / 2 - r * 0.52;
  const bx = size / 2 + r * 0.52;
  // Key B over Key A on the top crossing, under on the bottom one: interlocked, not stacked
  const top = `M${bx - r} ${cy} A${r} ${r} 0 0 1 ${bx} ${cy - r}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><g fill="none" stroke-width="${stroke}"><circle cx="${bx}" cy="${cy}" r="${r}" stroke="${keyB}"/><circle cx="${ax}" cy="${cy}" r="${r}" stroke="${keyA}"/><path d="${top}" stroke="${keyB}"/></g></svg>`;
}
