#!/usr/bin/env bun
/** Viewport-sized slices of one page, for looking at long pages: bun scripts/slices.ts / 1440 paper [count] */
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [path = "/", width = "1440", theme = "paper", count = "8"] = process.argv.slice(2);
const w = Number(width);
const h = w < 600 ? 844 : 900;
const OUT = join(import.meta.dir, "../screens/slices");
mkdirSync(OUT, { recursive: true });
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
const ctx = await b.newContext({ viewport: { width: w, height: h } });
await ctx.addInitScript((t) => localStorage.setItem("twokey-theme", t), theme);
const p = await ctx.newPage();
p.on("pageerror", (e) => console.log("pageerror", e.message));
p.on("response", (r) => r.status() >= 400 && console.log("http", r.status(), r.url()));
await p.goto(`http://localhost:6100${path}`, { waitUntil: "domcontentloaded" });
await p.waitForTimeout(3000);
const total = await p.evaluate(() => document.documentElement.scrollHeight);
const n = Math.min(Number(count), Math.ceil(total / h));
const name = path === "/" ? "home" : path.slice(1).replaceAll("/", "_");
for (let i = 0; i < n; i++) {
  await p.evaluate((y) => window.scrollTo(0, y), i * h);
  await p.waitForTimeout(Number(process.env.SLICE_WAIT ?? 700));
  const f = join(OUT, `${name}-${w}-${theme}-${i}.png`);
  await p.screenshot({ path: f });
  strip(f);
}
console.log(`${n} slices of ${total}px`);
await b.close();
