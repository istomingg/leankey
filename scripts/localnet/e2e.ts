#!/usr/bin/env bun
/**
 * End to end on a real local validator (Agave, sBPF v3), through the `leankey` CLI and the core
 * library: `bun scripts/localnet/e2e.ts`. Starts a fresh `leankey localnet`, runs every scenario,
 * prints "N/N passed" with the compute units measured, writes scripts/localnet/e2e-report.json,
 * and stops the validator.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  Action,
  CU_MAX,
  PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  associatedTokenAddress,
  concat,
  createAtaIdempotentIx,
  decryptSeed,
  fromHex,
  getVault,
  initVaultIx,
  setComputeUnitLimit,
  signWithdrawal,
  u64le,
  vaultHistory,
  withdrawSolIx,
  wots,
  generateSeed,
  MemoryJournal,
  decodeIntent,
  type IntentJournal,
  type JournalEntry,
} from "@twokey/core";

const ROOT = join(import.meta.dir, "../..");
const DIR = join(ROOT, ".localnet/e2e");
const RPC = "http://127.0.0.1:8899";
const programId = new PublicKey(PROGRAM_ID.localnet);
const conn = new Connection(RPC, "confirmed");
const ENV = { ...process.env, LEANKEY_LOCALNET_DIR: DIR, LEANKEY_PASSWORD: "e2e-password-1", LEANKEY_NETWORK: "localnet", NO_COLOR: "1" };

/* ------------------------------------------------------------------ harness */

interface Check { name: string; ok: boolean; detail: string; ms: number }
const checks: Check[] = [];
const cu: Record<string, number[]> = {};
const note = (k: string, v: number) => (cu[k] ??= []).push(v);

async function check(name: string, fn: () => Promise<string | void>) {
  const t = Date.now();
  try {
    const detail = (await fn()) ?? "";
    checks.push({ name, ok: true, detail, ms: Date.now() - t });
    console.log(`  ok    ${name}${detail ? `  (${detail})` : ""}`);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    checks.push({ name, ok: false, detail, ms: Date.now() - t });
    console.log(`  FAIL  ${name}\n        ${detail}`);
  }
}

function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(msg);
}

function cli(args: string[], extraEnv: Record<string, string> = {}): any {
  const r = spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), ...args, "--json"], {
    cwd: ROOT, env: { ...ENV, ...extraEnv }, encoding: "utf8",
  });
  const text = (r.stdout ?? "").trim();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`leankey ${args[0]}: not JSON: ${text || r.stderr}`);
  }
  if (r.status !== 0 && !parsed.error) throw new Error(`leankey ${args[0]} exited ${r.status}: ${r.stderr}`);
  return parsed;
}

function ok(args: string[], extraEnv: Record<string, string> = {}) {
  const r = cli(args, extraEnv);
  if (r.error) throw new Error(`leankey ${args.join(" ")}: ${r.error}`);
  return r;
}

async function sendRaw(ixs: TransactionInstruction[], signers: Keypair[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: signers[0]!.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(...signers);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  const t = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  const err = t?.meta?.err ? JSON.stringify(t.meta.err) : "";
  const code = /"Custom":(\d+)/.exec(err);
  return { sig, ok: !err, err, code: code ? Number(code[1]) : null, cu: t?.meta?.computeUnitsConsumed ?? 0 };
}

const balance = async (pk: PublicKey) => BigInt(await conn.getBalance(pk, "confirmed"));
async function tokenAmount(acct: PublicKey): Promise<bigint> {
  const info = await conn.getAccountInfo(acct, "confirmed");
  if (!info) return -1n;
  return Buffer.from(info.data).readBigUInt64LE(64);
}

/** A fresh mint (SPL Token or Token-2022, no extensions) with `amount` minted to `to`. */
async function makeMint(payer: Keypair, to: PublicKey, decimals: number, amount: bigint, tokenProgram: PublicKey) {
  const mint = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(82);
  const { ata, instruction } = createAtaIdempotentIx(payer.publicKey, to, mint.publicKey, tokenProgram);
  const r = await sendRaw([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, lamports: rent, space: 82, programId: tokenProgram }),
    new TransactionInstruction({ programId: tokenProgram, keys: [{ pubkey: mint.publicKey, isSigner: false, isWritable: true }], data: Buffer.from(concat(Uint8Array.of(20, decimals), payer.publicKey.toBytes(), Uint8Array.of(0))) }),
    instruction,
    new TransactionInstruction({
      programId: tokenProgram,
      keys: [
        { pubkey: mint.publicKey, isSigner: false, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.from(concat(Uint8Array.of(7), u64le(amount))),
    }),
  ], [payer, mint]);
  assert(r.ok, `mint setup failed: ${r.err}`);
  return mint.publicKey;
}

/** The CLI's journal file, read by the core API. */
class FileJournal implements IntentJournal {
  constructor(private path: string) {}
  private read(): Record<string, JournalEntry> {
    return existsSync(this.path) ? JSON.parse(readFileSync(this.path, "utf8")) : {};
  }
  async get(vault: string, k: bigint) {
    return this.read()[`${vault}:${k}`];
  }
  async put(e: JournalEntry) {
    const a = this.read();
    a[`${e.vault}:${e.keyIndex}`] = e;
    writeFileSync(this.path, JSON.stringify(a, null, 2));
  }
}

/* ------------------------------------------------------------------ run */

async function main() {
  console.log("Lean Key localnet e2e\n");
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: ENV });
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const up = spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--detach", "--reset"], { cwd: ROOT, env: ENV, encoding: "utf8" });
  if (up.status !== 0) throw new Error(`localnet did not start: ${up.stderr}${up.stdout}`);
  const wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(DIR, "wallet.json"), "utf8"))));
  const W = join(DIR, "wallet.json");
  const P = join(DIR, "pq.seed");
  const P2 = join(DIR, "pq-restored.seed");
  const started = Date.now();
  let words: string[] = [];
  let seed = new Uint8Array();
  let vault = PublicKey.default;
  const dest = Keypair.generate().publicKey;
  let splMint = PublicKey.default;
  let t22Mint = PublicKey.default;
  const recipient = Keypair.generate().publicKey;
  const attacker = Keypair.generate();
  await (async () => {
    const s = await conn.requestAirdrop(attacker.publicKey, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(s, "confirmed");
  })();

  await check("the program on localnet is byte-for-byte the release build", async () => {
    const r = ok(["verify", programId.toBase58()]);
    assert(r.match === true, "hash mismatch");
    assert(r.upgradeAuthority, "no upgrade authority reported");
    return `sha256 ${r.onchainSha256.slice(0, 16)}…`;
  });

  await check("keygen writes an encrypted seed file (mode 600, no words inside)", async () => {
    const r = ok(["keygen", "--out", P, "--show-words"]);
    words = r.words;
    assert(words.length === 24, "not 24 words");
    const st = statSync(P);
    assert((st.mode & 0o777) === 0o600, `mode ${(st.mode & 0o777).toString(8)}`);
    const text = readFileSync(P, "utf8");
    assert(!words.some((w) => text.includes(`"${w}"`)), "a word is in the file");
    seed = await decryptSeed(JSON.parse(text), ENV.LEANKEY_PASSWORD);
    assert(seed.length === 32, "seed length");
    return r.kdf;
  });

  await check("the 24 words restore the same seed; a wrong password is refused", async () => {
    ok(["keygen", "--out", P2, "--import"], { LEANKEY_WORDS: words.join(" ") });
    const restored = await decryptSeed(JSON.parse(readFileSync(P2, "utf8")), ENV.LEANKEY_PASSWORD);
    assert(Buffer.from(restored).equals(Buffer.from(seed)), "restored seed differs");
    const bad = cli(["open", "--owner", W, "--pq", P], { LEANKEY_PASSWORD: "wrong-password" });
    assert(bad.error && /wrong password/.test(bad.error), bad.error ?? "opened");
  });

  await check("open: the vault is at its PDA with key #0 = the seed's first key", async () => {
    const r = ok(["open", "--owner", W, "--pq", P]);
    vault = new PublicKey(r.vault);
    note("InitVault", r.computeUnits);
    const v = await getVault(conn, programId, vault);
    assert(v && v.state.keyIndex === 0n, "no vault at key 0");
    const expect = wots.pkHash(seed, { programId: programId.toBytes(), vault: vault.toBytes(), keyIndex: 0n });
    assert(Buffer.from(v.state.pkHash).equals(Buffer.from(expect)), "pk_hash differs");
    return `${r.computeUnits} CU`;
  });

  await check("deposit 3 SOL", async () => {
    const before = await balance(vault);
    ok(["deposit", vault.toBase58(), "3", "--from", W]);
    assert((await balance(vault)) - before === 3n * LAMPORTS_PER_SOL_N, "balance did not rise by 3 SOL");
  });

  await check("send 0.5 SOL: exactly that arrives, key #0 → #1", async () => {
    const r = ok(["send", vault.toBase58(), dest.toBase58(), "0.5", "--owner", W, "--pq", P]);
    note("WithdrawSol", r.computeUnits);
    assert((await balance(dest)) === 500_000_000n, "destination balance");
    const v = await getVault(conn, programId, vault);
    assert(v!.state.keyIndex === 1n, `key ${v!.state.keyIndex}`);
    return `${r.computeUnits} CU`;
  });

  await check("send to the owner's own wallet, key #1 → #2", async () => {
    const before = await balance(wallet.publicKey);
    const r = ok(["send", vault.toBase58(), wallet.publicKey.toBase58(), "0.1", "--owner", W, "--pq", P]);
    note("WithdrawSol", r.computeUnits);
    const after = await balance(wallet.publicKey);
    assert(after - before === 100_000_000n - 5000n, `owner delta ${after - before}`);
    return `${r.computeUnits} CU`;
  });

  await check("refused before signing: more than is above rent (no key used)", async () => {
    const r = cli(["send", vault.toBase58(), dest.toBase58(), "100", "--owner", W, "--pq", P]);
    assert(r.error && /rent-exempt|above/.test(r.error), r.error ?? "sent");
    const j = await new FileJournal(P + ".journal.json").get(vault.toBase58(), 2n);
    assert(!j, "the journal has an entry: a key was used");
  });

  await check("refused before signing: an empty destination below its rent minimum", async () => {
    const r = cli(["send", vault.toBase58(), Keypair.generate().publicKey.toBase58(), "0.0001", "--owner", W, "--pq", P]);
    assert(r.error && /rent-exempt/.test(r.error), r.error ?? "sent");
  });

  await check("SPL token: deposit 100, send 40 to a new wallet (its token account created)", async () => {
    splMint = await makeMint(wallet, wallet.publicKey, 6, 1_000_000_000n, TOKEN_PROGRAM_ID);
    ok(["deposit", vault.toBase58(), "100", "--mint", splMint.toBase58(), "--from", W]);
    const vAta = associatedTokenAddress(vault, splMint, TOKEN_PROGRAM_ID);
    assert((await tokenAmount(vAta)) === 100_000_000n, "vault token balance");
    const r = ok(["send", vault.toBase58(), recipient.toBase58(), "40", "--mint", splMint.toBase58(), "--owner", W, "--pq", P]);
    note("WithdrawToken (SPL)", r.computeUnits);
    assert((await tokenAmount(associatedTokenAddress(recipient, splMint, TOKEN_PROGRAM_ID))) === 40_000_000n, "recipient");
    assert((await tokenAmount(vAta)) === 60_000_000n, "vault after");
    return `${r.computeUnits} CU`;
  });

  await check("Token-2022: deposit 10, send 3", async () => {
    t22Mint = await makeMint(wallet, wallet.publicKey, 9, 50n * 10n ** 9n, TOKEN_2022_PROGRAM_ID);
    ok(["deposit", vault.toBase58(), "10", "--mint", t22Mint.toBase58(), "--from", W]);
    const r = ok(["send", vault.toBase58(), recipient.toBase58(), "3", "--mint", t22Mint.toBase58(), "--owner", W, "--pq", P]);
    note("WithdrawToken (Token-2022)", r.computeUnits);
    assert((await tokenAmount(associatedTokenAddress(recipient, t22Mint, TOKEN_2022_PROGRAM_ID))) === 3n * 10n ** 9n, "recipient");
    return `${r.computeUnits} CU`;
  });

  // The attacker holds the owner's Ed25519 key (as in the Open Key Challenge) but not the PQ seed.
  await check("the owner's wallet key without the PQ seed moves nothing", async () => {
    const v = (await getVault(conn, programId, vault))!;
    const before = await balance(vault);
    const wrongSeed = generateSeed();
    const w = await signWithdrawal({
      seed: wrongSeed, programId, owner: wallet.publicKey, vault, keyIndex: v.state.keyIndex,
      action: Action.WithdrawSol, amount: 1_000_000_000n, destination: attacker.publicKey,
    }, new MemoryJournal());
    w.instructions[0] = setComputeUnitLimit(CU_MAX);
    const r = await sendRaw(w.instructions, [attacker, wallet]);
    assert(!r.ok && r.code === 6005, `expected BadSignature, got ${r.err || "success"}`);
    assert((await balance(vault)) === before, "vault balance changed");
    assert((await getVault(conn, programId, vault))!.state.keyIndex === v.state.keyIndex, "key moved");
    return "BadSignature (6005)";
  });

  await check("an old one-time signature is dead after rotation (replay)", async () => {
    const j = await new FileJournal(P + ".journal.json").get(vault.toBase58(), 0n);
    assert(j, "no journal entry for key #0");
    const i = decodeIntent(fromHex(j.intentHex));
    const r = await sendRaw([
      setComputeUnitLimit(CU_MAX),
      withdrawSolIx({ programId, owner: wallet.publicKey, vault, destination: i.destination, amount: i.amount, nextPkHash: i.nextPkHash, signature: fromHex(j.signatureHex) }),
    ], [wallet]);
    assert(!r.ok && r.code === 6005, `expected BadSignature, got ${r.err || "success"}`);
    return "BadSignature (6005)";
  });

  // A real one-time signature for intent X, recorded in the CLI's journal the way any signer must.
  const journalPath = P + ".journal.json";
  let x: Awaited<ReturnType<typeof signWithdrawal>> | null = null;
  const signX = async () => {
    if (x) return x;
    const v = (await getVault(conn, programId, vault))!;
    x = await signWithdrawal({
      seed, programId, owner: wallet.publicKey, vault, keyIndex: v.state.keyIndex,
      action: Action.WithdrawSol, amount: 10_000_000n, destination: dest,
    }, new FileJournal(journalPath));
    return x;
  };
  const tamper = (p: { amount?: bigint; destination?: PublicKey }) =>
    withdrawSolIx({
      programId, owner: wallet.publicKey, vault, destination: p.destination ?? dest,
      amount: p.amount ?? 10_000_000n, nextPkHash: x!.nextPkHash, signature: x!.signature,
    });

  await check("a valid signature with a changed amount is refused", async () => {
    await signX();
    const r = await sendRaw([setComputeUnitLimit(CU_MAX), tamper({ amount: 900_000_000n })], [wallet]);
    assert(!r.ok && r.code === 6005, `expected BadSignature, got ${r.err || "success"}`);
    return "BadSignature (6005)";
  });

  await check("a valid signature with a changed destination is refused", async () => {
    await signX();
    const r = await sendRaw([setComputeUnitLimit(CU_MAX), tamper({ destination: attacker.publicKey })], [wallet]);
    assert(!r.ok && r.code === 6005, `expected BadSignature, got ${r.err || "success"}`);
    return "BadSignature (6005)";
  });

  await check("a signed intent whose transaction never landed (stale blockhash) is kept for retry", async () => {
    await signX();
    const tx = new Transaction({ feePayer: wallet.publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58() }).add(...x!.instructions);
    tx.sign(wallet);
    let dropped = false;
    try {
      await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
    } catch {
      dropped = true;
    }
    assert(dropped, "a transaction with an unknown blockhash was accepted");
    const v = (await getVault(conn, programId, vault))!;
    assert(await new FileJournal(journalPath).get(vault.toBase58(), v.state.keyIndex), "journal entry missing");
    return "BlockhashNotFound; the journal keeps the intent";
  });

  await check("journal: a different intent for the same key is refused; the same intent is retried and lands", async () => {
    const r = cli(["send", vault.toBase58(), dest.toBase58(), "0.2", "--owner", W, "--pq", P]);
    assert(r.error && /already signed a different intent/.test(r.error), r.error ?? "sent");
    const before = await balance(dest);
    const p = ok(["pending", vault.toBase58(), "--owner", W, "--pq", P, "--send"]);
    note("WithdrawSol", p.computeUnits);
    assert((await balance(dest)) - before === 10_000_000n, "pending intent amount");
    return `${p.computeUnits} CU`;
  });

  await check("a valid token signature with a swapped asset is refused", async () => {
    const v = (await getVault(conn, programId, vault))!;
    const y = await signWithdrawal({
      seed, programId, owner: wallet.publicKey, vault, keyIndex: v.state.keyIndex,
      action: Action.WithdrawToken, mint: splMint, tokenProgram: TOKEN_PROGRAM_ID, decimals: 6,
      amount: 1_000_000n, destination: recipient,
    }, new FileJournal(journalPath));
    // the same signature, aimed at the vault's Token-2022 tokens instead
    const data = Buffer.from(y.instructions[1]!.data);
    const swapped = new TransactionInstruction({
      programId,
      keys: [
        { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: associatedTokenAddress(vault, t22Mint, TOKEN_2022_PROGRAM_ID), isSigner: false, isWritable: true },
        { pubkey: associatedTokenAddress(recipient, t22Mint, TOKEN_2022_PROGRAM_ID), isSigner: false, isWritable: true },
        { pubkey: t22Mint, isSigner: false, isWritable: false },
        { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: Buffer.from(concat(data.subarray(0, 9), Uint8Array.of(9), data.subarray(10))),
    });
    const r = await sendRaw([setComputeUnitLimit(CU_MAX), swapped], [wallet]);
    assert(!r.ok && r.code === 6005, `expected BadSignature, got ${r.err || "success"}`);
    const before = await tokenAmount(associatedTokenAddress(recipient, splMint, TOKEN_PROGRAM_ID));
    const p = ok(["pending", vault.toBase58(), "--owner", W, "--pq", P, "--send"]);
    note("WithdrawToken (SPL)", p.computeUnits);
    assert((await tokenAmount(associatedTokenAddress(recipient, splMint, TOKEN_PROGRAM_ID))) - before === 1_000_000n, "the signed intent was not what landed");
    return "BadSignature (6005); then the signed intent itself landed";
  });

  await check("another signer posing as the owner is refused (before any signature is checked)", async () => {
    const r = await sendRaw([
      setComputeUnitLimit(CU_MAX),
      withdrawSolIx({
        programId, owner: attacker.publicKey, vault, destination: attacker.publicKey, amount: 1_000_000n,
        nextPkHash: new Uint8Array(32).fill(1), signature: wots.placeholderSignature(),
      }),
    ], [attacker]);
    assert(!r.ok && r.code === 6001, `expected NotOwner, got ${r.err || "success"}`);
    return "NotOwner (6001)";
  });

  await check("send max SPL, then close the empty token account (rent back)", async () => {
    const s = ok(["send", vault.toBase58(), recipient.toBase58(), "max", "--mint", splMint.toBase58(), "--owner", W, "--pq", P]);
    note("WithdrawToken (SPL)", s.computeUnits);
    const before = await balance(dest);
    const vAta = associatedTokenAddress(vault, splMint, TOKEN_PROGRAM_ID);
    const rent = BigInt(await conn.getBalance(vAta));
    const r = ok(["close-token", vault.toBase58(), "--mint", splMint.toBase58(), "--to", dest.toBase58(), "--owner", W, "--pq", P]);
    note("CloseTokenAccount", r.computeUnits);
    assert(!(await conn.getAccountInfo(vAta)), "token account still there");
    assert((await balance(dest)) - before === rent, "rent not returned");
    return `${r.computeUnits} CU`;
  });

  await check("close the vault: everything above rent swept, tombstone stays", async () => {
    const v = (await getVault(conn, programId, vault))!;
    const before = await balance(dest);
    const r = ok(["close", vault.toBase58(), "--to", dest.toBase58(), "--owner", W, "--pq", P]);
    note("CloseVault", r.computeUnits);
    const after = (await getVault(conn, programId, vault))!;
    assert(after.state.closed, "not closed");
    assert(after.lamports === after.rentMin, "not at rent minimum");
    assert((await balance(dest)) - before === v.available, "sweep amount");
    assert(after.state.keyIndex === v.state.keyIndex + 1n, "key not rotated");
    return `${r.computeUnits} CU`;
  });

  await check("a closed vault can never be opened again (AlreadyOpen)", async () => {
    const pk0 = wots.pkHash(generateSeed(), { programId: programId.toBytes(), vault: vault.toBytes(), keyIndex: 0n });
    const r = await sendRaw([initVaultIx({ programId, owner: wallet.publicKey, vaultId: 0n, pkHash0: pk0 }).instruction], [wallet]);
    assert(!r.ok && r.code === 6003, `expected AlreadyOpen, got ${r.err || "success"}`);
    const c = cli(["open", "--owner", W, "--pq", P, "--id", "0"]);
    assert(c.error && /already open/.test(c.error), c.error ?? "opened");
    return "AlreadyOpen (6003)";
  });

  await check("tokens left in a closed vault can still be withdrawn", async () => {
    const r = ok(["send", vault.toBase58(), recipient.toBase58(), "max", "--mint", t22Mint.toBase58(), "--owner", W, "--pq", P]);
    note("WithdrawToken (Token-2022)", r.computeUnits);
    assert((await tokenAmount(associatedTokenAddress(vault, t22Mint, TOKEN_2022_PROGRAM_ID))) === 0n, "tokens left");
    return `${r.computeUnits} CU`;
  });

  await check("verify the vault: PDA derivation, program, tombstone", async () => {
    const r = ok(["verify", vault.toBase58()]);
    assert(r.addressMatches && r.knownProgram && r.closed, JSON.stringify(r));
  });

  await check("history decoded from the chain matches what happened", async () => {
    const h = await vaultHistory(conn, programId, vault, 50);
    const kinds = new Set(h.map((e) => e.kind));
    for (const k of ["opened", "deposit", "withdraw-sol", "withdraw-token", "close-token-account", "close-vault", "refused"])
      assert(kinds.has(k as never), `no ${k} in history`);
    const sends = h.filter((e) => e.kind === "withdraw-sol");
    assert(sends.some((e) => e.amount === 500_000_000n && e.keyIndex === 0n && e.digits?.length === 26), "0.5 SOL send at key #0");
    return `${h.length} entries`;
  });

  await check("a second vault of the same owner with the same seed is independent", async () => {
    const r = ok(["open", "--owner", W, "--pq", P]);
    assert(r.vaultId === "1", `vault id ${r.vaultId}`);
    const v = (await getVault(conn, programId, new PublicKey(r.vault)))!;
    assert(!Buffer.from(v.state.pkHash).equals(Buffer.from(wots.pkHash(seed, { programId: programId.toBytes(), vault: vault.toBytes(), keyIndex: 0n }))), "same key as vault #0");
  });

  const passed = checks.filter((c) => c.ok).length;
  const summary = Object.fromEntries(Object.entries(cu).map(([k, v]) => [k, { runs: v.length, min: Math.min(...v), max: Math.max(...v), avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length) }]));
  console.log(`\n${passed}/${checks.length} passed in ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  console.log("compute units measured on the validator:");
  for (const [k, s] of Object.entries(summary)) console.log(`  ${k.padEnd(28)} ${s.runs}×  ${s.min.toLocaleString("en-US")}–${s.max.toLocaleString("en-US")}, avg ${s.avg.toLocaleString("en-US")}`);
  const validator = spawnSync(join(ROOT, ".tools/solana-release/bin/solana-test-validator"), ["--version"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(import.meta.dir, "e2e-report.json"), JSON.stringify({
    generated: new Date().toISOString(), validator, passed, total: checks.length, checks, computeUnits: summary,
  }, null, 2) + "\n");
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: ENV });
  process.exit(passed === checks.length ? 0 : 1);
}

const LAMPORTS_PER_SOL_N = BigInt(LAMPORTS_PER_SOL);

main().catch((e) => {
  console.error(e);
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: ENV });
  process.exit(1);
});
