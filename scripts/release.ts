#!/usr/bin/env bun
/**
 * The release manifest: `bun scripts/release.ts` (after `make -C program release`, the CLI build
 * and the extension build). It collects the sha256 of the program, of every extension archive and
 * every CLI binary, the proofs.json hash and the source hash, and signs the manifest with two keys:
 * Ed25519 and ML-DSA-65 (FIPS 204). The site and `leankey verify` check both.
 *
 * Release keys live in .keys/ (git-ignored; created on first run). Losing them means the next
 * release is signed by new keys, which the site will show as such.
 *
 * Writes:
 *   apps/web/public/downloads/<version>/release.json   the signed manifest
 *   apps/web/public/downloads/<version>/cli/*          the CLI binaries
 *   apps/web/data/release/*                             what the site reads (proofs, reports, sources)
 */
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { ed25519 } from "@noble/curves/ed25519.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { randomBytes } from "node:crypto";
import { PROGRAM_ID } from "@twokey/core";

const ROOT = join(import.meta.dir, "..");
const read = (p: string) => readFileSync(join(ROOT, p));
const json = (p: string) => JSON.parse(read(p).toString("utf8"));
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

const version: string = json("apps/cli/package.json").version;
const DL = join(ROOT, "apps/web/public/downloads", version);
const DATA = join(ROOT, "apps/web/data/release");
mkdirSync(DL, { recursive: true });
mkdirSync(DATA, { recursive: true });

/* ------------------------------------------------------------------ inputs, checked */

const program = json("program/release/program.json");
const so = read("program/release/twokey.so");
if (sha256(so) !== program.sha256) throw new Error("program/release/twokey.so does not match program.json");
const proofsBytes = read("program/release/proofs.json");
const proofs = JSON.parse(proofsBytes.toString("utf8"));
// program/scripts/proofs.ts refuses to write proofs.json if any theorem has sorry or a non-standard axiom
const STANDARD = new Set(["propext", "Classical.choice", "Quot.sound"]);
if (proofs.theorems.some((t: { axioms: string[] }) => t.axioms.some((a) => !STANDARD.has(a)))) throw new Error("proofs.json lists a non-standard axiom");

const cli = json("apps/cli/dist/cli.json");
mkdirSync(join(DL, "cli"), { recursive: true });
for (const b of cli.binaries) {
  const src = join(ROOT, "apps/cli/dist", b.file);
  if (sha256(readFileSync(src)) !== b.sha256) throw new Error(`${b.file} does not match cli.json`);
  copyFileSync(src, join(DL, "cli", b.file));
}
const ext = JSON.parse(readFileSync(join(DL, "extension.json"), "utf8"));
for (const f of ext.files) if (sha256(readFileSync(join(DL, f.file))) !== f.sha256) throw new Error(`${f.file} does not match extension.json`);

/* ------------------------------------------------------------------ keys */

const KEYS = join(ROOT, ".keys");
mkdirSync(KEYS, { recursive: true, mode: 0o700 });
const keyFile = join(KEYS, "release-keys.json");
if (!existsSync(keyFile)) {
  writeFileSync(keyFile, JSON.stringify({ ed25519Seed: hex(randomBytes(32)), mldsa65Seed: hex(randomBytes(32)), createdAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  console.log("created new release keys in .keys/release-keys.json (keep them; they are not in the repo)");
}
const seeds = JSON.parse(readFileSync(keyFile, "utf8"));
const edSecret = Uint8Array.from(Buffer.from(seeds.ed25519Seed, "hex"));
const edPublic = ed25519.getPublicKey(edSecret);
const pq = ml_dsa65.keygen(Uint8Array.from(Buffer.from(seeds.mldsa65Seed, "hex")));

/* ------------------------------------------------------------------ manifest */

const manifest = {
  name: "Lean Key",
  version,
  createdAt: new Date().toISOString(),
  commit: proofs.commit ?? null,
  sourceHash: proofs.sourceHash,
  program: {
    file: "twokey.so",
    sha256: program.sha256,
    bytes: program.bytes,
    toolchain: { lean: proofs.lean, leanSvm: proofs.leanSvm?.rev ?? proofs.leanSvm },
    deployments: Object.fromEntries(Object.entries(PROGRAM_ID).filter(([, id]) => id)),
  },
  proofs: {
    sha256: sha256(proofsBytes),
    theorems: proofs.theorems.length,
    sorry: 0,
    axioms: [...new Set(proofs.theorems.flatMap((t: { axioms: string[] }) => t.axioms))].sort(),
  },
  extension: ext.files.map((f: { browser: string; file: string; sha256: string; bytes: number }) => ({ browser: f.browser, file: `downloads/${version}/${f.file}`, sha256: f.sha256, bytes: f.bytes })),
  cli: cli.binaries.map((b: { file: string; target: string; sha256: string; bytes: number }) => ({ target: b.target, file: `downloads/${version}/cli/${b.file}`, sha256: b.sha256, bytes: b.bytes })),
};

const payload = JSON.stringify(manifest, null, 2);
const msg = new TextEncoder().encode(payload);
const edSig = ed25519.sign(msg, edSecret);
const pqSig = ml_dsa65.sign(msg, pq.secretKey);
if (!ed25519.verify(edSig, msg, edPublic) || !ml_dsa65.verify(pqSig, msg, pq.publicKey)) throw new Error("a signature does not verify");

const release = {
  format: "twokey-release-v1",
  note: "Both signatures are over the UTF-8 bytes of `payload`, exactly as stored.",
  payload,
  signatures: {
    ed25519: { publicKey: hex(edPublic), signature: hex(edSig) },
    mldsa65: { publicKey: hex(pq.publicKey), signature: hex(pqSig), standard: "FIPS 204 ML-DSA-65" },
  },
};
writeFileSync(join(DL, "release.json"), JSON.stringify(release, null, 2) + "\n");

/* ------------------------------------------------------------------ what the site reads */

const keysPublic = {
  ed25519: hex(edPublic),
  mldsa65: hex(pq.publicKey),
  mldsa65Sha256: sha256(pq.publicKey),
};
writeFileSync(join(DATA, "release-keys.json"), JSON.stringify(keysPublic, null, 2) + "\n");
writeFileSync(join(DATA, "release.json"), JSON.stringify(release, null, 2) + "\n");
copyFileSync(join(ROOT, "program/release/program.json"), join(DATA, "program.json"));
copyFileSync(join(ROOT, "program/release/proofs.json"), join(DATA, "proofs.json"));
copyFileSync(join(ROOT, "scripts/localnet/e2e-report.json"), join(DATA, "e2e-localnet.json"));
if (existsSync(join(ROOT, "apps/extension/tests/e2e-report.json"))) copyFileSync(join(ROOT, "apps/extension/tests/e2e-report.json"), join(DATA, "e2e-extension.json"));
if (existsSync(join(ROOT, "apps/web/tests/app-e2e-report.json"))) copyFileSync(join(ROOT, "apps/web/tests/app-e2e-report.json"), join(DATA, "e2e-app.json"));
copyFileSync(join(DL, "extension.json"), join(DATA, "extension.json"));
writeFileSync(join(DATA, "cli.json"), JSON.stringify({ ...cli, files: manifest.cli }, null, 2) + "\n");

// the Lean sources the proofs page links to, served by the site itself
const LEAN = join(DATA, "lean");
rmSync(LEAN, { recursive: true, force: true });
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith(".lean") ? [join(d, f)] : []));
const sources = [join(ROOT, "program/Twokey.lean"), join(ROOT, "program/Vectors.lean"), ...walk(join(ROOT, "program/Twokey"))].filter(existsSync);
for (const f of sources) {
  const to = join(LEAN, relative(join(ROOT, "program"), f));
  mkdirSync(dirname(to), { recursive: true });
  cpSync(f, to);
}

console.log(`release ${version}`);
console.log(`  program   ${program.sha256} (${program.bytes} B)`);
console.log(`  proofs    ${manifest.proofs.sha256} (${manifest.proofs.theorems} theorems)`);
console.log(`  extension ${manifest.extension.length} archives, cli ${manifest.cli.length} binaries`);
console.log(`  ed25519   ${keysPublic.ed25519}`);
console.log(`  ml-dsa-65 public key sha256 ${keysPublic.mldsa65Sha256} (${pq.publicKey.length} B), signature ${pqSig.length} B`);
console.log(`  wrote apps/web/public/downloads/${version}/release.json and apps/web/data/release/ (${sources.length} Lean files)`);
