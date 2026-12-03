#!/usr/bin/env bun
/** Single-file `leankey` binaries for macOS arm64/x64 and Linux x64, with their sha256 (dist/cli.json). */
import { mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version as string;
const TARGETS = [
  ["bun-darwin-arm64", "leankey-macos-arm64"],
  ["bun-darwin-x64", "leankey-macos-x64"],
  ["bun-linux-x64", "leankey-linux-x64"],
] as const;

mkdirSync(DIST, { recursive: true });
const out: { file: string; target: string; bytes: number; sha256: string }[] = [];
for (const [target, name] of TARGETS) {
  const outfile = join(DIST, name);
  const r = Bun.spawnSync(["bun", "build", "--compile", `--target=${target}`, "--minify", join(ROOT, "src/main.ts"), "--outfile", outfile], { stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) throw new Error(`build for ${target} failed`);
  const bytes = readFileSync(outfile);
  out.push({ file: name, target, bytes: statSync(outfile).size, sha256: createHash("sha256").update(bytes).digest("hex") });
}
writeFileSync(join(DIST, "cli.json"), JSON.stringify({ version: VERSION, binaries: out }, null, 2) + "\n");
for (const b of out) console.log(`${b.file.padEnd(22)} ${(b.bytes / 1e6).toFixed(1)} MB  sha256 ${b.sha256}`);
