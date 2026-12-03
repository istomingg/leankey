#!/usr/bin/env bun
/**
 * Open Key Challenge: a vault whose owner's Ed25519 private key is published.
 *
 *   bun scripts/challenge.ts --network devnet --payer <keypair.json> --fund 0.5 \
 *     --seed-out ~/twokey-challenge/devnet-pq.seed
 *
 * - The owner keypair is generated here and written, on purpose, to the public file
 *   apps/web/data/challenge.<network>.json: the site shows its private key to everyone.
 * - The post-quantum seed is generated here, encrypted with a password (LEANKEY_PASSWORD or the
 *   terminal) and written only to --seed-out, which must be outside this repository. It is never
 *   printed unless --show-words is given.
 * - The payer funds the vault's rent and the deposit; the owner account is left empty (anyone could
 *   take what it holds: its key is public).
 * - Mainnet only with --confirm-mainnet, run by the person who funds it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { homedir } from "node:os";
import bs58 from "bs58";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  DEFAULT_RPC,
  PROGRAM_ID,
  encryptSeed,
  generateSeed,
  openVault,
  rentExempt,
  seedToWords,
  VAULT_SIZE,
  getVault,
  type Network,
} from "@twokey/core";

const ROOT = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (k: string) => args.includes(`--${k}`);
const die = (m: string): never => {
  console.error(`error: ${m}`);
  process.exit(1);
};
const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : resolve(p));

const network = (opt("network") ?? "devnet") as Network;
if (!(network in DEFAULT_RPC)) die(`unknown network ${network}`);
if (network === "mainnet" && !has("confirm-mainnet")) die("mainnet needs --confirm-mainnet, run by whoever funds the vault");
const programId = new PublicKey(opt("program") ?? PROGRAM_ID[network] ?? die(`no program id for ${network}`));
const rpc = opt("rpc") ?? DEFAULT_RPC[network];
const payerPath = opt("payer") ?? die("--payer <keypair.json> is required");
const fund = BigInt(Math.round(Number(opt("fund") ?? "0.5") * LAMPORTS_PER_SOL));
const seedOut = expand(opt("seed-out") ?? die("--seed-out <path outside the repository> is required"));
if (!relative(ROOT, seedOut).startsWith("..")) die(`--seed-out must be outside the repository (${ROOT})`);
if (existsSync(seedOut)) die(`${seedOut} exists; refusing to overwrite`);
const publicFile = join(ROOT, "apps/web/data", `challenge.${network}.json`);
if (existsSync(publicFile) && !has("replace")) die(`${publicFile} exists (a challenge vault is already set up; --replace to make a new one)`);
const password = process.env.LEANKEY_PASSWORD ?? die("set LEANKEY_PASSWORD (8+ characters) to encrypt the PQ seed");

const conn = new Connection(rpc, "confirmed");
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(expand(payerPath), "utf8"))));

async function main() {
  const owner = Keypair.generate();
  const seed = generateSeed();
  const enc = await encryptSeed(seed, password);
  mkdirSync(dirname(seedOut), { recursive: true, mode: 0o700 });
  writeFileSync(seedOut, JSON.stringify(enc, null, 2) + "\n", { mode: 0o600 });

  const o = openVault(seed, programId, owner.publicKey, 0n);
  const rent = await rentExempt(conn, VAULT_SIZE);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  // the payer gives the owner exactly the vault's rent; the owner opens the vault, the payer pays the fee
  const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: owner.publicKey, lamports: rent }),
    o.instruction,
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: o.vault, lamports: fund }),
  );
  tx.sign(payer, owner);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const c = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (c.value.err) die(`opening failed: ${JSON.stringify(c.value.err)}`);
  const v = await getVault(conn, programId, o.vault);
  if (!v) die("the vault did not appear");

  const pub = {
    network,
    programId: programId.toBase58(),
    vault: o.vault.toBase58(),
    owner: owner.publicKey.toBase58(),
    ownerSecretBase58: bs58.encode(owner.secretKey),
    ownerSecretJson: Array.from(owner.secretKey),
    createdSlot: Number(v!.state.createdSlot),
    openedSignature: sig,
    fundedLamports: fund.toString(),
    note: "The owner's Ed25519 private key is public on purpose. The vault's post-quantum seed is not in this repository.",
  };
  mkdirSync(dirname(publicFile), { recursive: true });
  writeFileSync(publicFile, JSON.stringify(pub, null, 2) + "\n");

  console.log(`challenge vault ${o.vault.toBase58()} on ${network}`);
  console.log(`  owner (public key AND private key published) ${owner.publicKey.toBase58()}`);
  console.log(`  balance ${(Number(v!.lamports) / LAMPORTS_PER_SOL).toFixed(9)} SOL, slot ${v!.state.createdSlot}, tx ${sig}`);
  console.log(`  public file  ${relative(ROOT, publicFile)}`);
  console.log(`  PQ seed      ${seedOut} (encrypted; not in the repository)`);
  if (has("show-words")) console.log(`  words        ${seedToWords(seed).join(" ")}`);
  console.log(`\nset CHALLENGE_VAULT=${o.vault.toBase58()} for the site (or in /admin)`);
}

main().catch((e) => die(e instanceof Error ? e.message : String(e)));
