/**
 * Talking to a cluster: reading vaults, their tokens and history, and sending a withdrawal safely.
 * Shared by the CLI, the extension and the site; runs in browsers and in Bun.
 *
 * The safe send order (docs/concepts.mdx):
 *   1. simulate with a placeholder signature: every check the program makes before the WOTS+
 *      verification must pass, so the run must stop exactly at BadSignature (6005);
 *   2. check locally what the program checks after it (balances, rent, frozen accounts);
 *   3. sign under the journal rule (one key index, one intent, ever);
 *   4. simulate with the real signature; 5. send, and on failure retry only the same intent.
 */
import { Buffer } from "buffer";
import {
  Connection,
  type Commitment,
  type ConnectionConfig,
  type FetchFn,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
  type ParsedAccountData,
  type VersionedTransactionResponse,
} from "@solana/web3.js";
import { concat, u64le, toHex, fromHex } from "./bytes";
import { decodeVault, decodeInstruction, parseEventLogs, explainError, VAULT_SIZE, type VaultState } from "./decode";
import { Action, decodeIntent, encodeIntent, type Intent } from "./intent";
import { Op, PROGRAM_ERRORS } from "./instructions";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, associatedTokenAddress } from "./pda";
import {
  buildIntent,
  instructionsFor,
  signWithdrawal,
  type IntentJournal,
  type JournalEntry,
  type PreparedWithdrawal,
  type WithdrawalRequest,
} from "./vault";
import { digits, placeholderSignature } from "./wots";

export interface TokenHolding {
  account: PublicKey;
  mint: PublicKey;
  amount: bigint;
  decimals: number;
  tokenProgram: PublicKey;
  frozen: boolean;
}

export interface VaultView {
  address: PublicKey;
  state: VaultState;
  lamports: bigint;
  rentMin: bigint;
  /** Lamports a withdrawal can take now: everything above the rent-exempt minimum. */
  available: bigint;
  tokens: TokenHolding[];
}

const rentCache = new Map<string, bigint>();
export async function rentExempt(conn: Connection, size: number): Promise<bigint> {
  const k = `${conn.rpcEndpoint}:${size}`;
  const hit = rentCache.get(k);
  if (hit !== undefined) return hit;
  const v = BigInt(await conn.getMinimumBalanceForRentExemption(size));
  rentCache.set(k, v);
  return v;
}

export async function tokenHoldings(conn: Connection, owner: PublicKey): Promise<TokenHolding[]> {
  const out: TokenHolding[] = [];
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const r = await conn.getParsedTokenAccountsByOwner(owner, { programId });
    for (const { pubkey, account } of r.value) {
      const info = (account.data as ParsedAccountData).parsed?.info;
      if (!info) continue;
      out.push({
        account: pubkey,
        mint: new PublicKey(info.mint),
        amount: BigInt(info.tokenAmount.amount),
        decimals: Number(info.tokenAmount.decimals),
        tokenProgram: programId,
        frozen: info.state === "frozen",
      });
    }
  }
  return out;
}

/** The vault at `address`, or null if there is none (or it is not this program's). */
export async function getVault(conn: Connection, programId: PublicKey, address: PublicKey): Promise<VaultView | null> {
  const acc = await conn.getAccountInfo(address, "confirmed");
  if (!acc || !acc.owner.equals(programId) || acc.data.length !== VAULT_SIZE) return null;
  const state = decodeVault(new Uint8Array(acc.data));
  const lamports = BigInt(acc.lamports);
  const rentMin = await rentExempt(conn, VAULT_SIZE);
  const tokens = await tokenHoldings(conn, address);
  return { address, state, lamports, rentMin, available: lamports > rentMin ? lamports - rentMin : 0n, tokens };
}

/** Every vault of `owner` (a getProgramAccounts query on the owner field). */
export async function findVaults(conn: Connection, programId: PublicKey, owner: PublicKey) {
  const r = await conn.getProgramAccounts(programId, {
    commitment: "confirmed",
    filters: [{ dataSize: VAULT_SIZE }, { memcmp: { offset: 2, bytes: owner.toBase58() } }],
  });
  return r
    .map(({ pubkey, account }) => ({ address: pubkey, lamports: BigInt(account.lamports), state: decodeVault(new Uint8Array(account.data)) }))
    .sort((a, b) => (a.state.vaultId < b.state.vaultId ? -1 : 1));
}

/* ------------------------------------------------------------------ SPL helpers (no extra deps) */

export function createAtaIdempotentIx(payer: PublicKey, owner: PublicKey, mint: PublicKey, tokenProgram = TOKEN_PROGRAM_ID) {
  const ata = associatedTokenAddress(owner, mint, tokenProgram);
  return {
    ata,
    instruction: new TransactionInstruction({
      programId: ASSOCIATED_TOKEN_PROGRAM_ID,
      keys: [
        { pubkey: payer, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: tokenProgram, isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]),
    }),
  };
}

export function transferCheckedIx(p: {
  source: PublicKey; mint: PublicKey; destination: PublicKey; authority: PublicKey;
  amount: bigint; decimals: number; tokenProgram?: PublicKey;
}) {
  return new TransactionInstruction({
    programId: p.tokenProgram ?? TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: p.source, isSigner: false, isWritable: true },
      { pubkey: p.mint, isSigner: false, isWritable: false },
      { pubkey: p.destination, isSigner: false, isWritable: true },
      { pubkey: p.authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(concat(Uint8Array.of(12), u64le(p.amount), Uint8Array.of(p.decimals))),
  });
}

export interface MintInfo {
  mint: PublicKey;
  decimals: number;
  tokenProgram: PublicKey;
  /** Token-2022 TransferHook extension naming a program: Lean Key refuses these. */
  transferHook: boolean;
}

export async function getMint(conn: Connection, mint: PublicKey): Promise<MintInfo> {
  const acc = await conn.getAccountInfo(mint, "confirmed");
  if (!acc) throw new Error(`mint ${mint.toBase58()} not found`);
  const tokenProgram = acc.owner;
  if (!tokenProgram.equals(TOKEN_PROGRAM_ID) && !tokenProgram.equals(TOKEN_2022_PROGRAM_ID))
    throw new Error(`${mint.toBase58()} is not a token mint`);
  const d = new Uint8Array(acc.data);
  let transferHook = false;
  if (tokenProgram.equals(TOKEN_2022_PROGRAM_ID) && d.length > 166) {
    let o = 166;
    while (o + 4 <= d.length) {
      const type = d[o]! | (d[o + 1]! << 8);
      const len = d[o + 2]! | (d[o + 3]! << 8);
      if (type === 14 && len >= 64 && d.subarray(o + 4 + 32, o + 4 + 64).some((b) => b !== 0)) transferHook = true;
      if (type === 0 && len === 0) break;
      o += 4 + len;
    }
  }
  return { mint, decimals: d[44]!, tokenProgram, transferHook };
}

/* ------------------------------------------------------------------ simulation */

export interface SimResult {
  ok: boolean;
  code: number | null;
  error: string;
  logs: string[];
  unitsConsumed: number;
}

export async function simulate(conn: Connection, ixs: TransactionInstruction[], feePayer: PublicKey): Promise<SimResult> {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = feePayer;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  // Unsigned, with the cluster's latest blockhash (sigVerify must stay off with replaceRecentBlockhash).
  const r = await conn.simulateTransaction(new VersionedTransaction(tx.compileMessage()), { replaceRecentBlockhash: true, commitment: "confirmed" });
  const v = r.value;
  const logs = v.logs ?? [];
  const errStr = v.err ? JSON.stringify(v.err) : "";
  const m = /"Custom":(\d+)/.exec(errStr);
  return {
    ok: !v.err,
    code: m ? Number(m[1]) : null,
    error: v.err ? explainError(v.err, logs) : "",
    logs,
    unitsConsumed: v.unitsConsumed ?? 0,
  };
}

/* ------------------------------------------------------------------ the safe withdrawal */

export class PreflightError extends Error {
  constructor(message: string, public logs: string[] = []) {
    super(message);
  }
}

export interface PreparedSend {
  prepared: PreparedWithdrawal;
  /** All instructions of the transaction (token sends may create the recipient's account first). */
  instructions: TransactionInstruction[];
  simulatedUnits: number;
  vault: VaultView;
}

/** What the request will do, checked against the chain, before any one-time key is used. */
export async function preflight(conn: Connection, r: WithdrawalRequest, feePayer: PublicKey) {
  const vault = await getVault(conn, r.programId, r.vault);
  if (!vault) throw new PreflightError("No Lean Key vault at this address on this network.");
  if (!vault.state.owner.equals(r.owner)) throw new PreflightError(`This vault's owner is ${vault.state.owner.toBase58()}, not ${r.owner.toBase58()}.`);
  if (vault.state.keyIndex !== r.keyIndex) throw new PreflightError(`The vault is at key #${vault.state.keyIndex}, not #${r.keyIndex}. Refresh and try again.`);
  const pre: TransactionInstruction[] = [];

  if (r.action === Action.WithdrawSol) {
    if (r.amount <= 0n) throw new PreflightError("Amount must be above zero.");
    if (r.amount > vault.available) throw new PreflightError(`Only ${vault.available} lamports are above the vault's rent-exempt minimum.`);
    if (r.destination.equals(r.vault)) throw new PreflightError("The vault cannot send to itself.");
    const destLamports = BigInt((await conn.getBalance(r.destination, "confirmed")) ?? 0);
    const rent0 = await rentExempt(conn, 0);
    if (destLamports === 0n && r.amount < rent0)
      throw new PreflightError(`The destination is an empty account: send at least ${rent0} lamports so it is rent-exempt.`);
  }
  if (r.action === Action.WithdrawToken) {
    if (!r.mint) throw new PreflightError("A token withdrawal needs a mint.");
    const mint = await getMint(conn, r.mint);
    if (mint.transferHook) throw new PreflightError("This Token-2022 mint has a transfer hook. Lean Key refuses those.");
    r.tokenProgram = mint.tokenProgram;
    r.decimals = mint.decimals;
    const holding = vault.tokens.find((t) => t.mint.equals(mint.mint) && t.account.equals(associatedTokenAddress(r.vault, mint.mint, mint.tokenProgram)));
    if (!holding) throw new PreflightError("The vault holds none of this token.");
    if (holding.frozen) throw new PreflightError("The vault's token account is frozen by the mint's freeze authority.");
    if (r.amount <= 0n || r.amount > holding.amount) throw new PreflightError(`The vault holds ${holding.amount} base units of this token.`);
    if (!r.destinationTokenAccount) {
      const { ata, instruction } = createAtaIdempotentIx(feePayer, r.destination, mint.mint, mint.tokenProgram);
      const exists = await conn.getAccountInfo(ata, "confirmed");
      if (!exists) pre.push(instruction);
      else {
        const parsed = await conn.getParsedAccountInfo(ata, "confirmed");
        if ((parsed.value?.data as ParsedAccountData)?.parsed?.info?.state === "frozen")
          throw new PreflightError("The recipient's token account is frozen.");
      }
    }
  }
  if (r.action === Action.CloseTokenAccount) {
    if (!r.mint) throw new PreflightError("Closing a token account needs its mint.");
    const mint = await getMint(conn, r.mint);
    r.tokenProgram = mint.tokenProgram;
    const ata = r.vaultTokenAccount ?? associatedTokenAddress(r.vault, mint.mint, mint.tokenProgram);
    const holding = vault.tokens.find((t) => t.account.equals(ata));
    if (!holding) throw new PreflightError("The vault has no such token account.");
    if (holding.amount !== 0n) throw new PreflightError("Withdraw the tokens first: only an empty token account can be closed.");
  }
  if (r.action === Action.CloseVault) {
    if (vault.state.closed) throw new PreflightError("This vault is already closed.");
  }

  // 1. Placeholder signature: the program must get all the way to the WOTS+ check.
  const { intent, extra } = buildIntent(r);
  const dry = instructionsFor(r, intent, placeholderSignature(), extra);
  const sim = await simulate(conn, [...pre, ...dry.instructions], feePayer);
  if (sim.code !== 6005) {
    const why = sim.ok ? "a placeholder signature was accepted (wrong program?)" : sim.error;
    throw new PreflightError(`Refused before signing, no one-time key used: ${why}`, sim.logs);
  }
  return { vault, pre };
}

/** Preflight, sign under the journal rule, and simulate with the real signature. */
export async function prepareSend(
  conn: Connection,
  r: WithdrawalRequest,
  journal: IntentJournal,
  feePayer: PublicKey,
  opts: { skipSimulation?: boolean } = {},
): Promise<PreparedSend> {
  const existing = await journal.get(r.vault.toBase58(), r.keyIndex);
  let pre: TransactionInstruction[] = [];
  let vault: VaultView;
  if (existing) {
    // Retrying the one intent this key signed: no new decisions, just the same bytes again.
    const v = await getVault(conn, r.programId, r.vault);
    if (!v) throw new PreflightError("No Lean Key vault at this address on this network.");
    vault = v;
    if (r.mint && (r.action === Action.WithdrawToken || r.action === Action.CloseTokenAccount)) {
      const mint = await getMint(conn, r.mint);
      r.tokenProgram = mint.tokenProgram;
      r.decimals = mint.decimals;
      if (r.action === Action.WithdrawToken && !r.destinationTokenAccount) {
        const { ata, instruction } = createAtaIdempotentIx(feePayer, r.destination, mint.mint, mint.tokenProgram);
        if (!(await conn.getAccountInfo(ata, "confirmed"))) pre.push(instruction);
      }
    }
  } else {
    ({ vault, pre } = await preflight(conn, r, feePayer));
  }
  const prepared = await signWithdrawal(r, journal);
  const instructions = [...pre, ...prepared.instructions];
  if (opts.skipSimulation) return { prepared, instructions, simulatedUnits: 0, vault };
  const sim = await simulate(conn, instructions, feePayer);
  if (!sim.ok) throw new PreflightError(`Signed, but the simulation failed: ${String(sim.error).replace(/\.+$/, "")}. Retry the same intent once the cause is fixed.`, sim.logs);
  return { prepared, instructions, simulatedUnits: sim.unitsConsumed, vault };
}

/** The request that re-sends the intent a journal entry holds. */
export function requestFromJournal(
  entry: JournalEntry,
  seed: Uint8Array,
  owner: PublicKey,
  extra: { tokenProgram?: PublicKey; decimals?: number; recipientWallet?: PublicKey } = {},
): WithdrawalRequest {
  const i = decodeIntent(fromHex(entry.intentHex));
  return {
    seed,
    programId: i.programId,
    owner,
    vault: i.vault,
    keyIndex: i.keyIndex,
    action: i.action,
    mint: i.asset,
    tokenProgram: extra.tokenProgram,
    decimals: extra.decimals,
    amount: i.amount,
    destination: extra.recipientWallet ?? i.destination,
    destinationTokenAccount: i.action === Action.WithdrawToken ? i.destination : undefined,
    vaultTokenAccount: undefined,
  };
}

/* ------------------------------------------------------------------ history */

export type HistoryKind =
  | "opened"
  | "deposit"
  | "withdraw-sol"
  | "withdraw-token"
  | "close-token-account"
  | "close-vault"
  | "refused"
  | "other";

export interface HistoryEntry {
  signature: string;
  slot: number;
  blockTime: number | null;
  ok: boolean;
  kind: HistoryKind;
  error?: string;
  errorCode?: number;
  vault?: string;
  owner?: string;
  keyIndex?: bigint;
  amount?: bigint;
  mint?: string;
  decimals?: number;
  destination?: string;
  computeUnits?: number;
  fee: number;
  /** Change of the vault's lamports in this transaction. */
  solDelta: bigint;
  /** The 26 digit heights the WOTS+ signature revealed (withdrawals only). */
  digits?: number[];
}

/** Decode one transaction as Lean Key activity on `vault` (or on any vault, when `vault` is omitted). */
export function decodeTransaction(tx: VersionedTransactionResponse, programId: PublicKey, vault?: PublicKey): HistoryEntry[] {
  const meta = tx.meta;
  const msg = tx.transaction.message;
  const keys = msg.getAccountKeys({ accountKeysFromLookups: meta?.loadedAddresses ?? undefined });
  const all: PublicKey[] = [];
  for (let i = 0; i < keys.length; i++) all.push(keys.get(i)!);
  const logs = meta?.logMessages ?? [];
  const events = parseEventLogs(logs, programId);
  const errStr = meta?.err ? JSON.stringify(meta.err) : "";
  const code = /"Custom":(\d+)/.exec(errStr);
  const base = {
    signature: tx.transaction.signatures[0]!,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
    ok: !meta?.err,
    fee: meta?.fee ?? 0,
    computeUnits: meta?.computeUnitsConsumed ?? undefined,
  };
  const out: HistoryEntry[] = [];
  let ev = 0;
  for (const ci of msg.compiledInstructions) {
    if (!all[ci.programIdIndex]!.equals(programId)) continue;
    const accounts = ci.accountKeyIndexes.map((i) => all[i]!);
    const event = meta?.err ? undefined : events[ev++];
    const d = decodeInstruction(programId, ci.data, accounts, event?.keyIndex);
    if (!d) continue;
    const v = accounts[1]!;
    if (vault && !v.equals(vault)) continue;
    const vi = all.findIndex((k) => k.equals(v));
    const solDelta = vi >= 0 && meta ? BigInt(meta.postBalances[vi]!) - BigInt(meta.preBalances[vi]!) : 0n;
    const e: HistoryEntry = { ...base, kind: "other", vault: v.toBase58(), owner: accounts[0]!.toBase58(), solDelta };
    if (meta?.err) {
      e.kind = "refused";
      e.error = explainError(meta.err, logs);
      e.errorCode = code ? Number(code[1]) : undefined;
    } else if (d.op === Op.InitVault) {
      e.kind = "opened";
      e.keyIndex = 0n;
    } else if (d.intent) {
      e.kind = (["", "withdraw-sol", "withdraw-token", "close-token-account", "close-vault"] as const)[d.intent.action] as HistoryKind;
      e.keyIndex = event?.keyIndex;
      e.amount = event?.amount ?? d.intent.amount;
      e.destination = d.intent.destination.toBase58();
      let intent: Intent = d.intent;
      if (d.op === Op.WithdrawToken) {
        e.mint = d.intent.asset!.toBase58();
        e.decimals = d.decimals;
      }
      if (d.op === Op.CloseTokenAccount) {
        const acct = accounts[2]!.toBase58();
        const tb = meta?.preTokenBalances?.find((b) => all[b.accountIndex]?.toBase58() === acct);
        if (tb) {
          e.mint = tb.mint;
          intent = { ...d.intent, asset: new PublicKey(tb.mint) };
        }
      }
      if (d.op === Op.CloseVault) e.amount = -solDelta;
      if (event && (d.op !== Op.CloseTokenAccount || intent.asset)) e.digits = digits(encodeIntent(intent));
    }
    out.push(e);
  }
  if (out.length === 0 && vault && meta) {
    // Not a Lean Key instruction: a deposit of SOL or tokens to the vault.
    const vi = all.findIndex((k) => k.equals(vault));
    const solDelta = vi >= 0 ? BigInt(meta.postBalances[vi]!) - BigInt(meta.preBalances[vi]!) : 0n;
    const owner58 = vault.toBase58();
    const tokenIn = (meta.postTokenBalances ?? [])
      .filter((b) => b.owner === owner58)
      .map((b) => {
        const before = (meta.preTokenBalances ?? []).find((p) => p.accountIndex === b.accountIndex);
        return { mint: b.mint, decimals: b.uiTokenAmount.decimals, delta: BigInt(b.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount ?? "0") };
      })
      .find((t) => t.delta !== 0n);
    if (tokenIn) {
      out.push({ ...base, kind: tokenIn.delta > 0n ? "deposit" : "other", vault: owner58, amount: tokenIn.delta, mint: tokenIn.mint, decimals: tokenIn.decimals, solDelta });
    } else if (solDelta !== 0n) {
      out.push({ ...base, kind: solDelta > 0n ? "deposit" : "other", vault: owner58, amount: solDelta, solDelta });
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch that waits out rate limits: public RPCs answer HTTP 429 per method and per IP, often for
 * several seconds. Up to 7 tries over about 30 s (honouring Retry-After), then the 429 is returned.
 */
export const patientFetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(input, init);
    if (r.status !== 429 || attempt >= 6) return r;
    const after = Number(r.headers.get("retry-after"));
    const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 10_000) : Math.min(8_000, 700 * 2 ** attempt);
    await sleep(wait + Math.random() * 400);
  }
}) as unknown as FetchFn;

/** A Connection with patientFetch: every client of Lean Key (CLI, extension, site) makes its RPC this way. */
export function rpcConnection(url: string, commitment: Commitment = "confirmed", extra: Omit<ConnectionConfig, "commitment" | "fetch"> = {}): Connection {
  return new Connection(url, { ...extra, commitment, fetch: patientFetch, disableRetryOnRateLimit: true });
}

/** Transactions by signature, a few at a time: public RPCs count a batch as one request per item. */
export async function fetchTxs(conn: Connection, sigs: string[], batch = 5) {
  const out: VersionedTransactionResponse[] = [];
  for (let i = 0; i < sigs.length; i += batch) {
    const part = sigs.slice(i, i + batch);
    for (let attempt = 0; ; attempt++) {
      try {
        const got = await conn.getTransactions(part, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
        for (const t of got) if (t) out.push(t);
        break;
      } catch (e) {
        if (attempt >= 4 || !/429|rate limit/i.test(String(e))) throw e;
        await sleep(800 * 2 ** attempt);
      }
    }
  }
  return out;
}

/** A vault's history from the chain: its own transactions and those of its token accounts. */
export async function vaultHistory(conn: Connection, programId: PublicKey, vault: PublicKey, limit = 25): Promise<HistoryEntry[]> {
  const addrs = [vault, ...(await tokenHoldings(conn, vault)).map((t) => t.account)];
  const seen = new Map<string, number>();
  for (const a of addrs) {
    for (const s of await conn.getSignaturesForAddress(a, { limit }, "confirmed")) seen.set(s.signature, s.slot);
  }
  const sigs = [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([s]) => s);
  const txs = await fetchTxs(conn, sigs);
  return txs.flatMap((t) => decodeTransaction(t, programId, vault)).sort((a, b) => b.slot - a.slot);
}

/** The latest Lean Key activity on the whole program (the site's live feed). */
export async function programActivity(conn: Connection, programId: PublicKey, limit = 25, before?: string): Promise<HistoryEntry[]> {
  const sigs = await conn.getSignaturesForAddress(programId, { limit, before }, "confirmed");
  const txs = await fetchTxs(conn, sigs.map((s) => s.signature));
  return txs.flatMap((t) => decodeTransaction(t, programId)).sort((a, b) => b.slot - a.slot);
}



/* ------------------------------------------------------------------ confirmation without websockets */

/**
 * Wait for a signature by polling getSignatureStatuses: works where websockets do not (an
 * extension's service worker, serverless functions). Throws once the blockhash has expired; with
 * Lean Key that is safe, since a resend can only carry the same intent.
 */
export async function confirmSignature(conn: Connection, signature: string, lastValidBlockHeight: number, timeoutMs = 120_000, pollMs = 400) {
  const start = Date.now();
  for (let i = 0; ; i++) {
    const { value } = await conn.getSignatureStatuses([signature]);
    const st = value[0];
    if (st?.err) return { err: st.err, slot: st.slot };
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return { err: null, slot: st.slot };
    if (i % 5 === 4 && (await conn.getBlockHeight("confirmed")) > lastValidBlockHeight)
      throw new Error("The transaction expired before it landed. Nothing moved; it can be sent again.");
    if (Date.now() - start > timeoutMs) throw new Error(`No confirmation for ${signature} after ${timeoutMs / 1000} s.`);
    await sleep(pollMs);
  }
}
