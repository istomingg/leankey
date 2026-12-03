#!/usr/bin/env bun
/**
 * Runs the CLI quickstart on a fresh local validator and records what it really prints, for the
 * site (/cli and the terminal on the home page): `bun scripts/cli-examples.ts`.
 * Writes apps/web/data/release/cli-examples.json. The temporary directory is shown as
 * ~/.leankey/localnet (the CLI's default), and the 24 words keygen prints are not kept.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";

const ROOT = join(import.meta.dir, "..");
const DIR = join(ROOT, ".localnet/cli-examples");
const SHOWN = "~/.leankey/localnet";
const ENV = { ...process.env, LEANKEY_LOCALNET_DIR: DIR, LEANKEY_PASSWORD: "cli examples password", LEANKEY_NETWORK: "localnet", NO_COLOR: "1" };

interface Example { id: string; command: string; output: string; exitCode: number }
const examples: Example[] = [];

function leankey(id: string, args: string[], opts: { keep?: boolean } = {}) {
  const r = spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), ...args], { cwd: DIR, env: ENV, encoding: "utf8" });
  const home = process.env.HOME ?? "/nonexistent";
  let output = (r.stdout + r.stderr)
    .replaceAll(DIR, SHOWN)
    .replaceAll(DIR.replace(home, "~"), SHOWN)
    .replaceAll(join(ROOT, ".tools/solana-release/bin/"), "")
    .replaceAll(home, "~")
    .split("\n").map((l) => l.trimEnd()).join("\n")
    .trimEnd();
  if (id === "keygen") output = output.replace(/((?:\s*\d{1,2}\s+[a-z]+){24})/m, "\n  (the 24 words are printed here; write them on paper)");
  const command = `$ leankey ${args.map((a) => a.replaceAll(DIR, SHOWN)).join(" ")}`;
  if (opts.keep !== false) examples.push({ id, command, output, exitCode: r.status ?? -1 });
  if (r.status !== 0 && opts.keep !== false && !id.startsWith("refused")) throw new Error(`${command}\n${output}`);
  return output;
}

rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
try {
  leankey("localnet", ["localnet", "--detach", "--reset"]);
  const wallet = join(DIR, "wallet.json");
  const seed = join(DIR, "pq.seed");
  leankey("keygen", ["keygen", "--out", seed]);
  const open = leankey("open", ["open", "--owner", wallet, "--pq", seed]);
  const owner = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(wallet, "utf8")))).publicKey.toBase58();
  const v = open.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g)!.find((w) => w !== owner)!;
  const bob = Keypair.generate().publicKey.toBase58();
  leankey("deposit", ["deposit", v, "2.5", "--from", wallet]);
  leankey("send", ["send", v, bob, "1.0", "--owner", wallet, "--pq", seed]);
  leankey("status", ["status", v, "--pq", seed]);
  leankey("vaults", ["vaults", owner]);
  leankey("verify-vault", ["verify", v]);
  leankey("send-json", ["send", v, bob, "0.25", "--owner", wallet, "--pq", seed, "--json"]);
  // the owner's wallet key alone, with a seed that is not the vault's: the program refuses
  const other = join(DIR, "other.seed");
  leankey("keygen-other", ["keygen", "--out", other], { keep: false });
  leankey("refused", ["send", v, bob, "0.1", "--owner", wallet, "--pq", other]);
  leankey("proofs", ["proofs"]);
} finally {
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: ENV });
}

const out = join(ROOT, "apps/web/data/release");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "cli-examples.json"), JSON.stringify({ generatedAt: new Date().toISOString(), network: "localnet", examples }, null, 2) + "\n");
for (const e of examples) console.log(`${e.command}\n${e.output}\n`);
