#!/usr/bin/env bun
/** Put several slices side by side in one image: bun scripts/montage.ts out.png a.png b.png ... */
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const [out, ...files] = process.argv.slice(2);
const imgs = files.map((f) => `<img src="data:image/png;base64,${readFileSync(f).toString("base64")}">`).join("");
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 400, height: 400 } });
await p.setContent(`<body style="margin:0;display:flex;gap:8px;background:#888;width:max-content">${imgs}</body>`);
await p.waitForTimeout(200);
await p.screenshot({ path: out!, fullPage: true });
await b.close();
const d = readFileSync(out!);
const parts: Buffer[] = [d.subarray(0, 8)];
for (let i = 8; i < d.length; ) {
  const n = d.readUInt32BE(i);
  if (d.subarray(i + 4, i + 8).toString("ascii") !== "iCCP") parts.push(d.subarray(i, i + 12 + n));
  i += 12 + n;
}
writeFileSync(out!, Buffer.concat(parts));
