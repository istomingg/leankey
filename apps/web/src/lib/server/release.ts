/** Build artifacts the site shows: read from data/release (written by scripts/release.ts). */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config";

const DIR = join(DATA_DIR, "release");
const cache = new Map<string, { mtime: number; value: unknown }>();

export function readRelease<T>(file: string): T | null {
  const f = join(DIR, file);
  if (!existsSync(f)) return null;
  const mtime = statSync(f).mtimeMs;
  const c = cache.get(f);
  if (c && c.mtime === mtime) return c.value as T;
  const value = JSON.parse(readFileSync(f, "utf8")) as T;
  cache.set(f, { mtime, value });
  return value;
}

export interface Theorem {
  name: string;
  short: string;
  title: string | null;
  doc: string | null;
  statement: string;
  file: string;
  line: number;
  kind: string;
  axioms: string[];
}
export interface ProofsFile {
  generated: string;
  commit: string | null;
  sourceHash: string;
  lean: string;
  leanSvm: { repo: string; rev: string };
  program: { file: string; sha256: string; bytes: number };
  standardAxioms: string[];
  theorems: Theorem[];
}
export interface ProgramFile {
  sha256: string;
  bytes: number;
  built: string;
  measurements: Record<string, unknown>;
}
export interface E2EReport {
  generated?: string;
  ranAt?: string;
  validator?: string;
  browser?: string;
  passed: number;
  total: number;
  checks: { name: string; ok: boolean; detail: string; ms: number }[];
  computeUnits?: Record<string, { runs: number; min: number; max: number; avg: number }>;
}
export interface ExtensionFile {
  version: string;
  builtAt: string;
  wxt: string;
  safari: string;
  files: { browser: string; file: string; sha256: string; bytes: number; note: string }[];
}
export interface CliFile {
  version: string;
  binaries: { file: string; target: string; bytes: number; sha256: string }[];
  files: { target: string; file: string; sha256: string; bytes: number }[];
}
export interface CliExamples {
  generatedAt: string;
  network: string;
  examples: { id: string; command: string; output: string; exitCode: number }[];
}
export interface ReleaseFile {
  format: string;
  note: string;
  payload: string;
  signatures: { ed25519: { publicKey: string; signature: string }; mldsa65: { publicKey: string; signature: string; standard: string } };
}

export const proofs = () => readRelease<ProofsFile>("proofs.json");
export const program = () => readRelease<ProgramFile>("program.json");
export const e2eLocalnet = () => readRelease<E2EReport>("e2e-localnet.json");
export const e2eExtension = () => readRelease<E2EReport>("e2e-extension.json");
/** The site's /app with the real extension, on the network the site ran on (apps/web/tests/app-e2e.ts). */
export const e2eApp = () => readRelease<E2EReport & { network?: string }>("e2e-app.json");
export const extension = () => readRelease<ExtensionFile>("extension.json");
export const cli = () => readRelease<CliFile>("cli.json");
export const cliExamples = () => readRelease<CliExamples>("cli-examples.json");
export const release = () => readRelease<ReleaseFile>("release.json");
export const releaseKeys = () => readRelease<{ ed25519: string; mldsa65: string; mldsa65Sha256: string }>("release-keys.json");

export function example(id: string) {
  return cliExamples()?.examples.find((e) => e.id === id) ?? null;
}

/** A Lean source file served by /proofs/source, only from the copied tree. */
export function leanSource(path: string): string | null {
  if (!/^[A-Za-z0-9_/]+\.lean$/.test(path) || path.includes("..")) return null;
  const f = join(DIR, "lean", path);
  return existsSync(f) ? readFileSync(f, "utf8") : null;
}

/** Measured compute units of a SOL withdrawal (LiteSVM, release build), for honest fee notes. */
export function withdrawCu(): { min: number; max: number; worst: number | null; runs: number } | null {
  const m = program()?.measurements as Record<string, { runs: number; cuMin: number; cuMax: number }> | undefined;
  const w = m?.WithdrawSol;
  if (!w) return null;
  return { min: w.cuMin, max: w.cuMax, runs: w.runs, worst: m?.["WithdrawSol (worst of 4,000 intents)"]?.cuMax ?? null };
}
