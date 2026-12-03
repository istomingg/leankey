#!/usr/bin/env bun
/**
 * twokey: the Lean Key vault from a terminal. Every number it prints comes from the chain or from
 * the release artifacts (program/release) bundled into it.
 */
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, SendTransactionError, type TransactionInstruction } from "@solana/web3.js";
import {
  Action,
  seedMatchesVault,
  DEFAULT_MAINNET_LIMIT_SOL,
  DEFAULT_RPC,
  PROGRAM_ID,
  TAGLINE,
  associatedTokenAddress,
  createAtaIdempotentIx,
  encryptSeed,
  explainError,
  findVaults,
  formatUnits,
  generateSeed,
  getMint,
  getVault,
  openVault,
  prepareSend,
  requestFromJournal,
  seedToWords,
  setComputeUnitPrice,
  transferCheckedIx,
  vaultAddress,
  vaultHistory,
  wordsToSeed,
  PendingIntentError,
  PreflightError,
  fromHex,
  decodeIntent,
  ACTION_NAME,
  type Network,
  type WithdrawalRequest,
  type HistoryEntry,
  rpcConnection,
} from "@twokey/core";
import release from "../../../program/release/program.json";
import proofs from "../../../program/release/proofs.json";
import {
  CliError, parseArgs, flag, need, pos, pubkey, keypairOrPubkey, loadKeypair, loadSeed, password, readLine,
  journalFor, int, parseAmount, expandHome, dim, bold, blue, red, type Args,
} from "./io";
import { localnet } from "./localnet";

const VERSION = "0.1.0";

const HELP = `${bold("leankey")} ${VERSION}  ${dim(TAGLINE)}

  leankey keygen [--out pq.seed] [--import]             PQ seed: 24 words, saved encrypted
  leankey open --owner <keypair.json|PUBKEY> --pq pq.seed [--id N]
  leankey status <VAULT> [--pq pq.seed]
  leankey deposit <VAULT> <AMOUNT> [--mint MINT] --from <keypair.json> [--pq pq.seed: check it is yours]
  leankey send <VAULT> <TO> <AMOUNT|max> [--mint MINT] --owner <keypair.json> --pq pq.seed
  leankey close-token <VAULT> --mint MINT --to <ADDR> --owner <keypair.json> --pq pq.seed
  leankey close <VAULT> --to <ADDR> --owner <keypair.json> --pq pq.seed
  leankey pending <VAULT> --owner <keypair.json> --pq pq.seed [--send]
  leankey vaults <OWNER> [--pq pq.seed: mark which hold your key]
  leankey verify <VAULT|PROGRAM_ID>                     upgrade authority, .so hash = release, state
  leankey proofs [--all]                                theorems and their axioms (proofs.json)
  leankey localnet [--detach] [--reset] [--stop]        validator + program + funded wallet

  global: --network localnet|devnet|mainnet  --rpc URL  --program ID  --payer <keypair.json>
          --priority <micro-lamports per CU>  --skip-preflight (send even if the simulation fails)  --json
  passwords: asked on the terminal, or LEANKEY_PASSWORD for scripts`;

interface Ctx {
  network: Network;
  rpc: string;
  programId: PublicKey;
  conn: Connection;
  json: boolean;
  args: Args;
}

function context(a: Args, needProgram = true): Ctx {
  const network = (flag(a, "network") ?? process.env.LEANKEY_NETWORK ?? "mainnet") as Network;
  if (!(network in DEFAULT_RPC)) throw new CliError(`unknown network ${network} (localnet, devnet, mainnet)`);
  const rpc = flag(a, "rpc") ?? process.env.LEANKEY_RPC ?? DEFAULT_RPC[network];
  const pid = flag(a, "program") ?? process.env.LEANKEY_PROGRAM_ID ?? PROGRAM_ID[network];
  if (!pid && needProgram)
    throw new CliError(`Lean Key is not deployed on ${network}${network === "mainnet" ? " (mainnet needs the owner's go-ahead)" : ""}; pass --program`);
  return { network, rpc, programId: new PublicKey(pid || PublicKey.default), conn: rpcConnection(rpc), json: a.flags.json === true, args: a };
}

function out(ctx: { json: boolean }, text: string, data: unknown) {
  if (ctx.json) console.log(JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof PublicKey ? v.toBase58() : v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v), 2));
  else console.log(text);
}

const solStr = (l: bigint) => `${formatUnits(l, 9)} SOL`;

async function send(ctx: Ctx, ixs: TransactionInstruction[], signers: Keypair[], feePayer: Keypair) {
  const priority = flag(ctx.args, "priority");
  const all = priority ? [setComputeUnitPrice(BigInt(priority)), ...ixs] : ixs;
  const { blockhash, lastValidBlockHeight } = await ctx.conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: feePayer.publicKey, blockhash, lastValidBlockHeight }).add(...all);
  const uniq = new Map<string, Keypair>();
  for (const k of [feePayer, ...signers]) uniq.set(k.publicKey.toBase58(), k);
  tx.sign(...uniq.values());
  let signature: string;
  try {
    signature = await ctx.conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", skipPreflight: ctx.args.flags["skip-preflight"] === true });
  } catch (e) {
    if (e instanceof SendTransactionError) {
      const logs = (await e.getLogs(ctx.conn).catch(() => [])) ?? [];
      throw new CliError(explainError(e.transactionError ?? e.message, logs));
    }
    throw e;
  }
  const c = await ctx.conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  const t = await ctx.conn.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (c.value.err) throw new CliError(explainError(c.value.err, t?.meta?.logMessages ?? []));
  return { signature, slot: t?.slot ?? 0, cu: t?.meta?.computeUnitsConsumed ?? 0, fee: t?.meta?.fee ?? 0 };
}

function payerOr(ctx: Ctx, fallback?: Keypair): Keypair {
  const p = flag(ctx.args, "payer");
  if (p) return loadKeypair(p);
  if (!fallback) throw new CliError("--payer <keypair.json> is required to pay the fee");
  return fallback;
}

/* ------------------------------------------------------------------ keygen */

async function cmdKeygen(a: Args) {
  const path = expandHome(flag(a, "out") ?? "pq.seed");
  if (existsSync(path)) throw new CliError(`${path} exists; refusing to overwrite a seed`);
  let seed: Uint8Array;
  if (a.flags.import) {
    const words = process.env.LEANKEY_WORDS ?? (await readLine("the 24 words, separated by spaces: "));
    try {
      seed = wordsToSeed(words.trim().toLowerCase().split(/\s+/));
    } catch {
      throw new CliError("those are not 24 valid words with a matching checksum");
    }
  } else seed = generateSeed();
  const pw = await password("new password (8+ characters): ");
  if (!process.env.LEANKEY_PASSWORD && (await password("again: ")) !== pw) throw new CliError("the passwords differ");
  const enc = await encryptSeed(seed, pw);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(enc, null, 2) + "\n", { mode: 0o600 });
  const words = seedToWords(seed);
  const json = a.flags.json === true;
  if (json) {
    out({ json }, "", { file: path, kdf: `scrypt N=${enc.n} r=${enc.r} p=${enc.p}`, cipher: "AES-256-GCM", ...(a.flags["show-words"] ? { words } : {}) });
    return;
  }
  console.log(`wrote ${path} ${dim(`(scrypt N=${enc.n}, AES-256-GCM, mode 600)`)}`);
  if (!a.flags.import) {
    console.log(`\n${bold("Your post-quantum seed")} ${dim("(write these 24 words on paper; they are the only backup)")}\n`);
    for (let r = 0; r < 6; r++) {
      console.log(
        "  " + [0, 6, 12, 18].map((c) => `${String(c + r + 1).padStart(2)} ${words[c + r]!.padEnd(10)}`).join("  "),
      );
    }
    console.log(dim("\nAnyone with these words and your wallet key can withdraw. Nobody with only one of them can."));
  }
}

/* ------------------------------------------------------------------ open */

async function cmdOpen(ctx: Ctx) {
  const owner = keypairOrPubkey(need(ctx.args, "owner"));
  const seedPath = need(ctx.args, "pq");
  let vaultId: bigint;
  const idFlag = flag(ctx.args, "id");
  if (idFlag !== undefined) vaultId = BigInt(idFlag);
  else {
    const used = new Set((await findVaults(ctx.conn, ctx.programId, owner.pubkey)).map((v) => v.state.vaultId));
    vaultId = 0n;
    while (used.has(vaultId)) vaultId++;
  }
  const seed = await loadSeed(seedPath);
  const o = openVault(seed, ctx.programId, owner.pubkey, vaultId);
  const existing = await ctx.conn.getAccountInfo(o.vault, "confirmed");
  if (existing && existing.owner.equals(ctx.programId)) throw new CliError(`vault #${vaultId} of this owner is already open: ${o.vault.toBase58()}`);
  if (!owner.keypair) {
    const { blockhash } = await ctx.conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: owner.pubkey, recentBlockhash: blockhash }).add(o.instruction);
    const b64 = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
    out(ctx, `vault #${vaultId} will be ${o.vault.toBase58()}\nexternal owner: sign and send this transaction with ${owner.pubkey.toBase58()} (blockhash valid ~60 s):\n${b64}`, {
      vault: o.vault, vaultId, owner: owner.pubkey, pkHash0: Buffer.from(o.pkHash0).toString("hex"), unsignedTransaction: b64,
    });
    return;
  }
  const r = await send(ctx, [o.instruction], [owner.keypair], payerOr(ctx, owner.keypair));
  out(ctx, `opened ${bold(o.vault.toBase58())} ${dim(`(slot ${r.slot}, vault #${vaultId}, key #0, ${int(r.cu)} CU)`)}`, {
    vault: o.vault, vaultId, owner: owner.pubkey, keyIndex: 0, signature: r.signature, slot: r.slot, computeUnits: r.cu,
  });
}

/* ------------------------------------------------------------------ status, vaults */

function historyLine(h: HistoryEntry): string {
  const amt = h.mint ? `${formatUnits(h.amount ?? 0n, h.decimals ?? 0)} of ${h.mint.slice(0, 4)}…` : solStr(h.amount ?? 0n);
  const what = {
    opened: "opened",
    deposit: `deposit ${amt}`,
    "withdraw-sol": `sent ${amt} → ${h.destination?.slice(0, 4)}…`,
    "withdraw-token": `sent ${amt} → ${h.destination?.slice(0, 4)}…`,
    "close-token-account": `closed token account → ${h.destination?.slice(0, 4)}…`,
    "close-vault": `closed vault, swept ${amt} → ${h.destination?.slice(0, 4)}…`,
    refused: red(`refused: ${h.error}`),
    other: "other",
  }[h.kind];
  const key = h.keyIndex !== undefined && h.kind !== "opened" && h.kind !== "deposit" ? ` key #${h.keyIndex}→#${h.keyIndex + 1n}` : "";
  return `  ${dim(String(h.slot).padStart(9))}  ${what}${dim(key + (h.computeUnits ? `, ${int(h.computeUnits)} CU` : ""))}`;
}

async function cmdStatus(ctx: Ctx) {
  const addr = pubkey(pos(ctx.args, 1, "<VAULT>"), "vault address");
  const v = await getVault(ctx.conn, ctx.programId, addr);
  if (!v) throw new CliError(`no Lean Key vault at ${addr.toBase58()} on ${ctx.network}`);
  const history = await vaultHistory(ctx.conn, ctx.programId, addr, Number(flag(ctx.args, "limit") ?? 10));
  let pending: unknown = null;
  const seedPath = flag(ctx.args, "pq");
  if (seedPath) {
    const e = await journalFor(seedPath).get(addr.toBase58(), v.state.keyIndex);
    if (e) {
      const i = decodeIntent(fromHex(e.intentHex));
      pending = { keyIndex: e.keyIndex, action: ACTION_NAME[i.action], amount: i.amount, destination: i.destination, signedAt: new Date(e.createdAt).toISOString() };
    }
  }
  const lines = [
    `vault    ${bold(addr.toBase58())} ${dim(`(${ctx.network})`)}`,
    `owner    ${v.state.owner.toBase58()}`,
    `id       #${v.state.vaultId}`,
    `key      #${v.state.keyIndex}  ${dim("pk_hash " + Buffer.from(v.state.pkHash).toString("hex").slice(0, 16) + "…")}`,
    `state    ${v.state.closed ? "closed (tombstone; tokens still withdrawable)" : "open"}`,
    `balance  ${solStr(v.lamports)} ${dim(`(${solStr(v.available)} withdrawable; ${solStr(v.rentMin)} rent-exempt minimum)`)}`,
    ...v.tokens.map((t) => `token    ${formatUnits(t.amount, t.decimals)} ${dim(`mint ${t.mint.toBase58()}${t.frozen ? ", frozen" : ""}`)}`),
    ...(pending ? [`pending  ${red("key #" + v.state.keyIndex + " signed an intent that has not landed; only it can be sent (leankey pending --send)")}`] : []),
    `history  ${history.length ? "" : dim("none")}`,
    ...history.map(historyLine),
  ];
  out(ctx, lines.join("\n"), { ...v, history, pending, network: ctx.network });
}

async function cmdVaults(ctx: Ctx) {
  const owner = pubkey(pos(ctx.args, 1, "<OWNER>"), "owner");
  const vs = await findVaults(ctx.conn, ctx.programId, owner);
  // with --pq: mark which vaults hold a key of this seed (another seed's vault of the same owner is a look-alike)
  const seedPath = flag(ctx.args, "pq");
  const seed = seedPath && vs.length ? await loadSeed(seedPath) : null;
  const rows = vs.map((v) => ({ ...v, seedMatches: seed ? seedMatchesVault(seed, ctx.programId, v.address, v.state) : null }));
  const mark = (m: boolean | null) => (m === null ? "" : m ? "  your seed" : "  " + red("ANOTHER SEED: do not deposit"));
  out(ctx, rows.length ? rows.map((v) => `#${v.state.vaultId}  ${v.address.toBase58()}  key #${v.state.keyIndex}  ${solStr(v.lamports)}${v.state.closed ? "  closed" : ""}${mark(v.seedMatches)}`).join("\n") : dim("no vaults"), rows);
}

/* ------------------------------------------------------------------ deposit */

async function cmdDeposit(ctx: Ctx) {
  const addr = pubkey(pos(ctx.args, 1, "<VAULT>"), "vault address");
  const amountStr = pos(ctx.args, 2, "<AMOUNT>");
  const from = loadKeypair(need(ctx.args, "from"));
  const v = await getVault(ctx.conn, ctx.programId, addr);
  if (!v) throw new CliError(`${addr.toBase58()} is not a Lean Key vault on ${ctx.network}; refusing to send there`);
  if (v.state.closed) throw new CliError("this vault is closed; open a new one");
  const pqPath = flag(ctx.args, "pq");
  if (pqPath && !seedMatchesVault(await loadSeed(pqPath), ctx.programId, v.address, v.state))
    throw new CliError("this vault's one-time key does not come from that seed: it may be a look-alike opened with someone else's seed; refusing to deposit");
  const mintStr = flag(ctx.args, "mint");
  const payer = payerOr(ctx, from);
  if (!mintStr) {
    const lamports = parseAmount(amountStr, 9);
    if (ctx.network === "mainnet" && v.lamports + lamports > BigInt(DEFAULT_MAINNET_LIMIT_SOL) * 1_000_000_000n && ctx.args.flags.yes !== true)
      throw new CliError(`the program is an unaudited beta: the recommended limit is ${DEFAULT_MAINNET_LIMIT_SOL} SOL per vault (--yes to go past it)`);
    const r = await send(ctx, [SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: addr, lamports })], [from], payer);
    const after = BigInt(await ctx.conn.getBalance(addr, "confirmed"));
    out(ctx, `deposited ${solStr(lamports)} ${dim(`(slot ${r.slot}, vault balance ${solStr(after)})`)}`, { signature: r.signature, slot: r.slot, lamports, balance: after });
    return;
  }
  const mint = await getMint(ctx.conn, pubkey(mintStr, "mint"));
  if (mint.transferHook) throw new CliError("this Token-2022 mint has a transfer hook; Lean Key refuses those, the tokens could not be withdrawn");
  const amount = parseAmount(amountStr, mint.decimals);
  const source = associatedTokenAddress(from.publicKey, mint.mint, mint.tokenProgram);
  const { ata, instruction } = createAtaIdempotentIx(payer.publicKey, addr, mint.mint, mint.tokenProgram);
  const r = await send(
    ctx,
    [instruction, transferCheckedIx({ source, mint: mint.mint, destination: ata, authority: from.publicKey, amount, decimals: mint.decimals, tokenProgram: mint.tokenProgram })],
    [from],
    payer,
  );
  const bal = await ctx.conn.getTokenAccountBalance(ata, "confirmed");
  out(ctx, `deposited ${formatUnits(amount, mint.decimals)} ${dim(`(slot ${r.slot}, vault token account ${ata.toBase58().slice(0, 4)}… holds ${bal.value.uiAmountString})`)}`, {
    signature: r.signature, slot: r.slot, amount, mint: mint.mint, tokenAccount: ata, balance: bal.value.amount,
  });
}

/* ------------------------------------------------------------------ withdrawals */

async function withdraw(ctx: Ctx, action: Action, dest: PublicKey, amount: bigint | "max", mint?: PublicKey) {
  const addr = pubkey(pos(ctx.args, 1, "<VAULT>"), "vault address");
  const owner = loadKeypair(need(ctx.args, "owner"));
  const seedPath = need(ctx.args, "pq");
  const v = await getVault(ctx.conn, ctx.programId, addr);
  if (!v) throw new CliError(`no Lean Key vault at ${addr.toBase58()} on ${ctx.network}`);
  let amt: bigint;
  if (amount === "max") {
    if (action === Action.WithdrawSol) amt = v.available;
    else amt = v.tokens.find((t) => mint && t.mint.equals(mint))?.amount ?? 0n;
  } else amt = amount;
  const seed = await loadSeed(seedPath);
  const journal = journalFor(seedPath);
  const req: WithdrawalRequest = {
    seed, programId: ctx.programId, owner: owner.publicKey, vault: addr, keyIndex: v.state.keyIndex,
    action, mint: mint ?? null, amount: amt, destination: dest,
  };
  const payer = payerOr(ctx, owner);
  let prepared;
  try {
    prepared = await prepareSend(ctx.conn, req, journal, payer.publicKey, { skipSimulation: ctx.args.flags["skip-preflight"] === true });
  } catch (e) {
    if (e instanceof PendingIntentError)
      throw new CliError(`${e.message}\n  see it: leankey pending ${addr.toBase58()} --owner … --pq ${seedPath}`);
    if (e instanceof PreflightError) throw new CliError(e.message);
    throw e;
  }
  const k = v.state.keyIndex;
  const r = await send(ctx, prepared.instructions, [owner], payer);
  await journal.settle(addr.toBase58(), k, r.signature);
  return { r, k, amt, prepared };
}

async function cmdSend(ctx: Ctx) {
  const to = pubkey(pos(ctx.args, 2, "<TO>"), "destination");
  const amountStr = pos(ctx.args, 3, "<AMOUNT>");
  const mintStr = flag(ctx.args, "mint");
  if (!mintStr) {
    const amount = amountStr === "max" ? "max" : parseAmount(amountStr, 9);
    const { r, k, amt } = await withdraw(ctx, Action.WithdrawSol, to, amount);
    out(ctx, `sent ${solStr(amt)} to ${to.toBase58()} ${dim(`(slot ${r.slot}, key #${k} → #${k + 1n}, ${int(r.cu)} CU)`)}`, {
      signature: r.signature, slot: r.slot, amount: amt, destination: to, keyFrom: k, keyTo: k + 1n, computeUnits: r.cu,
    });
    return;
  }
  const mint = await getMint(ctx.conn, pubkey(mintStr, "mint"));
  const amount = amountStr === "max" ? "max" : parseAmount(amountStr, mint.decimals);
  const { r, k, amt, prepared } = await withdraw(ctx, Action.WithdrawToken, to, amount, mint.mint);
  out(ctx, `sent ${formatUnits(amt, mint.decimals)} of ${mint.mint.toBase58().slice(0, 4)}… to ${to.toBase58()} ${dim(`(slot ${r.slot}, key #${k} → #${k + 1n}, ${int(r.cu)} CU)`)}`, {
    signature: r.signature, slot: r.slot, amount: amt, mint: mint.mint, destination: to, tokenAccount: prepared.prepared.intent.destination, keyFrom: k, keyTo: k + 1n, computeUnits: r.cu,
  });
}

async function cmdCloseToken(ctx: Ctx) {
  const mint = pubkey(need(ctx.args, "mint"), "mint");
  const to = pubkey(need(ctx.args, "to"), "destination");
  const { r, k } = await withdraw(ctx, Action.CloseTokenAccount, to, 0n, mint);
  out(ctx, `closed the vault's token account, rent to ${to.toBase58()} ${dim(`(slot ${r.slot}, key #${k} → #${k + 1n}, ${int(r.cu)} CU)`)}`, {
    signature: r.signature, slot: r.slot, keyFrom: k, keyTo: k + 1n, computeUnits: r.cu,
  });
}

async function cmdClose(ctx: Ctx) {
  const to = pubkey(need(ctx.args, "to"), "destination");
  const addr = pubkey(pos(ctx.args, 1, "<VAULT>"), "vault address");
  const before = BigInt(await ctx.conn.getBalance(to, "confirmed"));
  const { r, k } = await withdraw(ctx, Action.CloseVault, to, 0n);
  const after = BigInt(await ctx.conn.getBalance(to, "confirmed"));
  const swept = after - before + BigInt(to.equals(loadKeypair(need(ctx.args, "owner")).publicKey) ? r.fee : 0);
  out(ctx, `closed ${addr.toBase58()} ${dim(`(slot ${r.slot}, key #${k} → #${k + 1n}, swept ${solStr(swept)}, ${int(r.cu)} CU); the address stays as a tombstone and can never be opened again`)}`, {
    signature: r.signature, slot: r.slot, swept, keyFrom: k, keyTo: k + 1n, computeUnits: r.cu,
  });
}

async function cmdPending(ctx: Ctx) {
  const addr = pubkey(pos(ctx.args, 1, "<VAULT>"), "vault address");
  const owner = loadKeypair(need(ctx.args, "owner"));
  const seedPath = need(ctx.args, "pq");
  const v = await getVault(ctx.conn, ctx.programId, addr);
  if (!v) throw new CliError(`no Lean Key vault at ${addr.toBase58()} on ${ctx.network}`);
  const journal = journalFor(seedPath);
  const e = await journal.get(addr.toBase58(), v.state.keyIndex);
  if (!e) {
    out(ctx, `no pending intent: key #${v.state.keyIndex} has not signed anything`, { pending: null });
    return;
  }
  const i = decodeIntent(fromHex(e.intentHex));
  const desc = `key #${e.keyIndex} signed: ${ACTION_NAME[i.action]} ${i.amount} → ${i.destination.toBase58()}${i.asset ? ` (mint ${i.asset.toBase58()})` : ""}, ${new Date(e.createdAt).toISOString()}`;
  if (!ctx.args.flags.send) {
    out(ctx, `${desc}\n${dim("send exactly this intent again with --send")}`, { pending: { ...e, intent: i } });
    return;
  }
  const seed = await loadSeed(seedPath);
  const req = requestFromJournal(e, seed, owner.publicKey);
  const payer = payerOr(ctx, owner);
  const prepared = await prepareSend(ctx.conn, req, journal, payer.publicKey).catch((err) => {
    throw new CliError(err.message);
  });
  const r = await send(ctx, prepared.instructions, [owner], payer);
  await journal.settle(addr.toBase58(), v.state.keyIndex, r.signature);
  out(ctx, `sent the pending intent ${dim(`(slot ${r.slot}, key #${e.keyIndex} → #${BigInt(e.keyIndex) + 1n}, ${int(r.cu)} CU)`)}`, { signature: r.signature, slot: r.slot, computeUnits: r.cu });
}

/* ------------------------------------------------------------------ verify, proofs */

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

async function cmdVerify(ctx: Ctx) {
  const addr = pubkey(pos(ctx.args, 1, "<VAULT|PROGRAM_ID>"));
  const acc = await ctx.conn.getAccountInfo(addr, "confirmed");
  if (!acc) throw new CliError(`no account at ${addr.toBase58()} on ${ctx.network}`);
  if (acc.owner.equals(UPGRADEABLE_LOADER) && acc.executable) {
    const programData = new PublicKey(acc.data.subarray(4, 36));
    const pd = await ctx.conn.getAccountInfo(programData, "confirmed");
    if (!pd) throw new CliError("program data account missing");
    const slot = pd.data.readBigUInt64LE(4);
    const hasAuth = pd.data[12] === 1;
    const authority = hasAuth ? new PublicKey(pd.data.subarray(13, 45)).toBase58() : null;
    const elf = pd.data.subarray(45);
    const body = elf.subarray(0, release.bytes);
    const tailZero = elf.subarray(release.bytes).every((b) => b === 0);
    const onchain = createHash("sha256").update(body).digest("hex");
    const match = onchain === release.sha256 && tailZero;
    const lines = [
      `program    ${bold(addr.toBase58())} ${dim(`(${ctx.network})`)}`,
      `loader     BPF upgradeable loader, deployed at slot ${slot}`,
      `authority  ${authority ?? "none: the program is immutable"}`,
      `on chain   sha256 ${onchain} ${dim(`(${release.bytes} B of ${elf.length} B)`)}`,
      `release    sha256 ${release.sha256} ${dim("(program/release/program.json)")}`,
      `result     ${match ? blue("the deployed program is byte-for-byte the release build") : red("MISMATCH: the deployed bytes are not this release")}`,
    ];
    out(ctx, lines.join("\n"), { program: addr, deploySlot: slot, upgradeAuthority: authority, onchainSha256: onchain, releaseSha256: release.sha256, match });
    if (!match) process.exitCode = 2;
    return;
  }
  const v = await getVault(ctx.conn, acc.owner, addr);
  if (!v) throw new CliError(`${addr.toBase58()} is neither a program nor a Lean Key vault`);
  const [derived, bump] = vaultAddress(acc.owner, v.state.owner, v.state.vaultId);
  const okAddr = derived.equals(addr) && bump === v.state.bump;
  const knownProgram = acc.owner.equals(ctx.programId);
  const lines = [
    `vault      ${bold(addr.toBase58())}`,
    `program    ${acc.owner.toBase58()} ${knownProgram ? dim(`(Lean Key on ${ctx.network})`) : red("(not the Lean Key program for this network)")}`,
    `address    ${okAddr ? `PDA of ["vault", owner, #${v.state.vaultId}] with bump ${bump}` : red("does not match its derivation")}`,
    `owner      ${v.state.owner.toBase58()}`,
    `key        #${v.state.keyIndex}, ${v.state.keyIndex} one-time keys used`,
    `state      ${v.state.closed ? "closed (tombstone)" : "open"}, created at slot ${v.state.createdSlot}`,
    `balance    ${solStr(v.lamports)}, rent-exempt minimum ${solStr(v.rentMin)}${v.lamports >= v.rentMin ? "" : red(" (below!)")}`,
  ];
  out(ctx, lines.join("\n"), { vault: addr, program: acc.owner, knownProgram, addressMatches: okAddr, ...v.state });
  if (!okAddr || !knownProgram) process.exitCode = 2;
}

function cmdProofs(a: Args) {
  const all = a.flags.all === true;
  const list = proofs.theorems.filter((t) => all || t.title);
  if (a.flags.json === true) return out({ json: true }, "", { ...proofs, theorems: list });
  const lines = [`${bold(String(proofs.theorems.length))} theorems checked by Lean's kernel ${dim(`(${proofs.lean}, lean-svm ${proofs.leanSvm.rev?.slice(0, 7)})`)}`, ""];
  let kind = "";
  for (const t of list) {
    if (t.kind !== kind) {
      kind = t.kind;
      lines.push(bold(kind));
    }
    lines.push(`  ${blue(t.short)}${t.title ? `  ${t.title}` : ""}`);
    lines.push(`    ${dim(`${t.file}:${t.line}  axioms: ${t.axioms.join(", ") || "none"}`)}`);
  }
  lines.push("", dim(`no sorry; nothing rests on more than ${proofs.standardAxioms.join(", ")}. Program sha256 ${proofs.program?.sha256}`));
  console.log(lines.join("\n"));
}

/* ------------------------------------------------------------------ main */

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const cmd = a._[0];
  if (cmd === "version" || a.flags.version) return console.log(VERSION);
  if (!cmd || a.flags.help || cmd === "help") return console.log(HELP);
  switch (cmd) {
    case "keygen": return cmdKeygen(a);
    case "proofs": return cmdProofs(a);
    case "localnet": return localnet(a);
    case "open": return cmdOpen(context(a));
    case "status": return cmdStatus(context(a));
    case "vaults": return cmdVaults(context(a));
    case "deposit": return cmdDeposit(context(a));
    case "send": return cmdSend(context(a));
    case "close-token": return cmdCloseToken(context(a));
    case "close": return cmdClose(context(a));
    case "pending": return cmdPending(context(a));
    case "verify": return cmdVerify(context(a, false));
    default: throw new CliError(`unknown command ${cmd}; see leankey help`);
  }
}

main().catch((e) => {
  const msg = e instanceof CliError ? e.message : e instanceof Error ? e.message : String(e);
  if (process.argv.includes("--json")) console.log(JSON.stringify({ error: msg }));
  else console.error(red("error: ") + msg);
  process.exit(1);
});
