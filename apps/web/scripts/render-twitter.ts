#!/usr/bin/env bun
/** Renders the X/Twitter avatar and header from brand/twitter/src: bun scripts/render-twitter.ts */
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../../brand/twitter");
const SRC = join(DIR, "src");
function strip(f: string) {
  const d = readFileSync(f);
  const parts: Buffer[] = [d.subarray(0, 8)];
  let i = 8;
  while (i < d.length) {
    const n = d.readUInt32BE(i);
    if (d.subarray(i + 4, i + 8).toString("ascii") !== "iCCP") parts.push(d.subarray(i, i + 12 + n));
    i += 12 + n;
  }
  writeFileSync(f, Buffer.concat(parts));
}
const b = await chromium.launch();
async function shot(html: string, w: number, h: number, scale: number, out: string) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await p.goto(`file://${html}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  const f = join(DIR, out);
  await p.screenshot({ path: f });
  strip(f);
  await p.close();
}
await shot(join(SRC, "banner.html"), 1500, 500, 1, "leankey-x-header-1500x500.png");
await shot(join(SRC, "banner.html"), 1500, 500, 2, "leankey-x-header-3000x1000.png");
const logo = readFileSync(join(SRC, "logo.html"), "utf8");
for (const [name, bg, a, bb] of [
  ["blue", "#0000FF", "#FFFFFF", "#A6A6FF"],
  ["light", "#F9FBFD", "#0000FF", "#6666FF"],
] as const) {
  const f = join(SRC, `_logo-${name}.html`);
  writeFileSync(f, logo.replace("BG", bg).replace(/stroke="B"/g, `stroke="${bb}"`).replace('stroke="A"', `stroke="${a}"`));
  await shot(f, 1000, 1000, 1, `leankey-x-avatar-${name}-1000.png`);
}
await b.close();
console.log("ok");
