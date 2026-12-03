#!/usr/bin/env bun
/** `make release`: program/release/ (tracked): program.json (sha256 and sizes of the .so) next to proofs.json. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const ROOT = join(import.meta.dir, "..");
const out = join(ROOT, "release");
mkdirSync(out, { recursive: true });
const so = readFileSync(join(ROOT, "build/twokey.so"));
const measurements = JSON.parse(readFileSync(join(ROOT, "build/measurements.json"), "utf8"));
const program = {
  file: "twokey.so",
  sha256: createHash("sha256").update(so).digest("hex"),
  bytes: so.length,
  built: statSync(join(ROOT, "build/twokey.so")).mtime.toISOString(),
  measurements,
};
writeFileSync(join(out, "program.json"), JSON.stringify(program, null, 2) + "\n");
copyFileSync(join(ROOT, "build/proofs.json"), join(out, "proofs.json"));
copyFileSync(join(ROOT, "build/vectors.json"), join(out, "vectors.json"));
copyFileSync(join(ROOT, "build/twokey.so"), join(out, "twokey.so"));
console.log(`program/release: twokey.so ${program.bytes} B sha256 ${program.sha256}`);
