#!/usr/bin/env bun
/**
 * Screenshots of the site at 1440×900 and 390×844 in both themes: `bun run screens [paths…]`.
 * Writes apps/web/screens/<page>-<w>-<theme>.png (full page) with the iCCP chunk removed.
 */
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:6100";
const OUT = join(import.meta.dir, "../screens");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const PAGES = args.length ? args : ["/", "/app", "/challenge", "/proofs", "/verify", "/extension", "/cli", "/docs", "/security", "/terms", "/privacy"];
const SIZES = process.argv.includes("--desktop") ? [[1440, 900]] : process.argv.includes("--mobile") ? [[390, 844]] : [[1440, 900], [390, 844]];
const THEMES = process.argv.includes("--paper") ? ["paper"] : process.argv.includes("--vault") ? ["vault"] : ["paper", "vault"];
const FULL = !process.argv.includes("--fold");

function stripIccp(f: string) {
  const d = readFileSync(f);
  const parts: Buffer[] = [d.subarray(0, 8)];
  let i = 8;
  while (i < d.length) {
    const n = d.readUInt32BE(i);
    const t = d.subarray(i + 4, i + 8).toString("ascii");
    if (t !== "iCCP") parts.push(d.subarray(i, i + 12 + n));
    i += 12 + n;
  }
  writeFileSync(f, Buffer.concat(parts));
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
for (const [w, h] of SIZES) {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: { width: w!, height: h! }, deviceScaleFactor: 1 });
    await ctx.addInitScript((t) => localStorage.setItem("twokey-theme", t), theme);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    for (const path of PAGES) {
      await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(3200);
      const name = (path === "/" ? "home" : path.slice(1).replaceAll("/", "_")) + `-${w}-${theme}.png`;
      await page.screenshot({ path: join(OUT, name), fullPage: FULL });
      stripIccp(join(OUT, name));
      console.log(`${name}${errors.length ? `  errors: ${errors.join(" | ").slice(0, 300)}` : ""}`);
      errors.length = 0;
    }
    await ctx.close();
  }
}
await browser.close();
