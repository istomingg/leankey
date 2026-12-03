/**
 * `leankey localnet`: a local validator with the Lean Key release build loaded at genesis as an
 * upgradeable program, and a funded wallet, ready to play with.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { PROGRAM_ID, DEFAULT_RPC } from "@twokey/core";
import soPath from "../../../program/release/twokey.so" with { type: "file" };
import { CliError, bold, dim, type Args } from "./io";

const DIR = process.env.LEANKEY_LOCALNET_DIR ?? join(homedir(), ".leankey", "localnet");
const RPC = DEFAULT_RPC.localnet;

/** Agave 4+ runs sBPF v3 programs, which lean-svm emits; older validators refuse them. */
const MIN_MAJOR = 4;

function versionOf(bin: string): number {
  const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
  const m = /solana-test-validator (\d+)\./.exec(r.stdout ?? "");
  return m ? Number(m[1]) : 0;
}

function findValidator(): string {
  const candidates: string[] = [];
  const env = process.env.LEANKEY_SOLANA_BIN;
  if (env) candidates.push(join(env, "solana-test-validator"));
  // inside the repository: .tools/solana-release (Agave 4.4.2)
  let d = process.cwd();
  for (let i = 0; i < 6; i++) {
    candidates.push(join(d, ".tools/solana-release/bin/solana-test-validator"));
    d = dirname(d);
  }
  const which = spawnSync("which", ["solana-test-validator"], { encoding: "utf8" });
  if (which.status === 0 && which.stdout.trim()) candidates.push(which.stdout.trim());
  const tooOld: string[] = [];
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    const v = versionOf(c);
    if (v >= MIN_MAJOR) return c;
    tooOld.push(`${c} (${v}.x)`);
  }
  throw new CliError(
    `no solana-test-validator ${MIN_MAJOR}.x or newer (sBPF v3) found${tooOld.length ? `; too old: ${tooOld.join(", ")}` : ""}. ` +
      `Install Agave: sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)", or set LEANKEY_SOLANA_BIN to its bin directory`,
  );
}

function keypairAt(path: string): Keypair {
  if (existsSync(path)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));
  const k = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(k.secretKey)), { mode: 0o600 });
  return k;
}

async function healthy(): Promise<boolean> {
  try {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }) });
    return (await r.json()).result === "ok";
  } catch {
    return false;
  }
}

export async function localnet(a: Args) {
  const pidFile = join(DIR, "validator.pid");
  if (a.flags.stop) {
    if (!existsSync(pidFile)) throw new CliError("no localnet started by leankey is running");
    const pid = Number(readFileSync(pidFile, "utf8"));
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
    rmSync(pidFile, { force: true });
    console.log(`stopped the validator (pid ${pid})`);
    return;
  }
  if (await healthy()) {
    throw new CliError(`a validator is already answering on ${RPC}${existsSync(pidFile) ? " (leankey localnet --stop to stop it)" : ""}`);
  }
  const bin = findValidator();
  mkdirSync(DIR, { recursive: true });
  const authority = keypairAt(join(DIR, "authority.json"));
  const wallet = keypairAt(join(DIR, "wallet.json"));
  // the embedded release build, written out for the validator
  const so = join(DIR, "twokey.so");
  writeFileSync(so, readFileSync(soPath));
  const args = [
    "--ledger", join(DIR, "ledger"),
    "--upgradeable-program", PROGRAM_ID.localnet, so, authority.publicKey.toBase58(),
    "--rpc-port", "8899",
    // gossip and the other sockets away from the defaults (8000…), which other local validators take
    "--gossip-port", process.env.LEANKEY_GOSSIP_PORT ?? "18000",
    "--dynamic-port-range", process.env.LEANKEY_PORT_RANGE ?? "18001-18100",
    "--faucet-port", process.env.LEANKEY_FAUCET_PORT ?? "19900",
    "--quiet",
  ];
  if (a.flags.reset || !existsSync(join(DIR, "ledger"))) args.push("--reset");
  const detach = a.flags.detach === true;
  const log = openSync(join(DIR, "validator.log"), "a");
  const child = spawn(bin, args, { detached: detach, stdio: ["ignore", log, log] });
  writeFileSync(pidFile, String(child.pid));
  const started = Date.now();
  while (!(await healthy())) {
    if (child.exitCode !== null) throw new CliError(`the validator exited (${child.exitCode}); see ${join(DIR, "validator.log")}`);
    if (Date.now() - started > 60_000) throw new CliError(`the validator did not answer within 60 s; see ${join(DIR, "validator.log")}`);
    await Bun.sleep(500);
  }
  const conn = new Connection(RPC, "confirmed");
  const sig = await conn.requestAirdrop(wallet.publicKey, 100 * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
  const bal = await conn.getBalance(wallet.publicKey, "confirmed");
  const walletPath = join(DIR, "wallet.json").replace(homedir(), "~");
  console.log(`${bold("localnet ready")}  ${RPC}  ${dim(`(${resolve(bin)})`)}`);
  console.log(`program  ${PROGRAM_ID.localnet} ${dim(`(release build, upgradeable, authority ${authority.publicKey.toBase58()})`)}`);
  console.log(`wallet   ${wallet.publicKey.toBase58()}  ${bal / LAMPORTS_PER_SOL} SOL  ${dim(walletPath)}`);
  console.log(dim(`\n  leankey keygen --out pq.seed
  leankey open --owner ${walletPath} --pq pq.seed --network localnet
  leankey deposit <VAULT> 2 --from ${walletPath} --network localnet
  leankey send <VAULT> <TO> 0.5 --owner ${walletPath} --pq pq.seed --network localnet
  leankey verify ${PROGRAM_ID.localnet} --network localnet`));
  if (detach) {
    child.unref();
    console.log(dim(`\nrunning in the background (pid ${child.pid}); stop it with: leankey localnet --stop`));
    process.exit(0);
  }
  console.log(dim("\nCtrl-C stops the validator"));
  const stop = () => {
    child.kill("SIGTERM");
    rmSync(pidFile, { force: true });
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  await new Promise(() => {});
}
