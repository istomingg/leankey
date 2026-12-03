/**
 * Everything the site reads from the chain, cached in this process:
 *  - an index of every Lean Key transaction (decoded by packages/core), grown incrementally;
 *  - the vault accounts (getProgramAccounts), for the totals;
 *  - a logsSubscribe on the program that pushes new events to SSE clients, with polling as backup.
 * Nothing here holds a key.
 */
import { Connection, PublicKey, type Logs } from "@solana/web3.js";
import { VAULT_SIZE, decodeVault, decodeTransaction, fetchTxs, rpcConnection, type HistoryEntry } from "@twokey/core";
import { NETWORK, PROGRAM, RPC_URL, WS_URL, challengeFile } from "./config";
import { getSettings } from "./settings";

export interface PublicEvent {
  signature: string;
  slot: number;
  blockTime: number | null;
  kind: HistoryEntry["kind"];
  ok: boolean;
  vault?: string;
  owner?: string;
  keyIndex?: string;
  amount?: string;
  mint?: string;
  decimals?: number;
  destination?: string;
  computeUnits?: number;
  error?: string;
  errorCode?: number;
  digits?: number[];
  challenge: boolean;
}

export interface Stats {
  network: string;
  programId: string;
  vaultsOpened: number;
  vaultsOpen: number;
  lamportsSecured: string;
  withdrawals: number;
  failedAttempts: number;
  challengeLamports: string | null;
  challengeFailedAttempts: number;
  updatedAt: number;
  indexed: number;
}

type Listener = (e: PublicEvent) => void;

interface State {
  conn: Connection;
  entries: Map<string, PublicEvent>;
  newest: string | undefined;
  loaded: boolean;
  refreshing: Promise<void> | null;
  lastRefresh: number;
  stats: Stats | null;
  statsAt: number;
  statsPromise: Promise<Stats> | null;
  listeners: Set<Listener>;
  subscribed: boolean;
  poll: ReturnType<typeof setInterval> | null;
}

const g = globalThis as unknown as { __twokeyChain?: State };

function state(): State {
  if (!g.__twokeyChain) {
    g.__twokeyChain = {
      conn: rpcConnection(RPC_URL, "confirmed", { wsEndpoint: WS_URL }),
      entries: new Map(),
      newest: undefined,
      loaded: false,
      refreshing: null,
      lastRefresh: 0,
      stats: null,
      statsAt: 0,
      statsPromise: null,
      listeners: new Set(),
      subscribed: false,
      poll: null,
    };
  }
  return g.__twokeyChain;
}

export const connection = () => state().conn;
export const programKey = () => (PROGRAM ? new PublicKey(PROGRAM) : null);

/** The challenge vault: the admin setting wins, else the file scripts/challenge.ts wrote. */
export function challengeVault(): string | null {
  const s = getSettings().challengeVault;
  if (s) return s;
  return challengeFile()?.vault ?? null;
}

function toPublic(e: HistoryEntry): PublicEvent {
  const cv = challengeVault();
  return {
    signature: e.signature,
    slot: e.slot,
    blockTime: e.blockTime,
    kind: e.kind,
    ok: e.ok,
    vault: e.vault,
    owner: e.owner,
    keyIndex: e.keyIndex?.toString(),
    amount: e.amount?.toString(),
    mint: e.mint,
    decimals: e.decimals,
    destination: e.destination,
    computeUnits: e.computeUnits,
    error: e.error,
    errorCode: e.errorCode,
    digits: e.digits,
    challenge: !!cv && e.vault === cv,
  };
}

/** Pull every program transaction newer than what the index has. */
async function refreshIndex(): Promise<PublicEvent[]> {
  const s = state();
  const pid = programKey();
  if (!pid) return [];
  const sigs: string[] = [];
  let before: string | undefined;
  for (let page = 0; page < 20; page++) {
    const got = await s.conn.getSignaturesForAddress(pid, { limit: 1000, before, until: s.newest }, "confirmed");
    for (const x of got) sigs.push(x.signature);
    if (got.length < 1000) break;
    before = got[got.length - 1]!.signature;
  }
  const fresh = sigs.filter((x) => !s.entries.has(x));
  if (fresh.length === 0) return [];
  const txs = await fetchTxs(s.conn, fresh);
  const added: PublicEvent[] = [];
  for (const tx of txs) {
    for (const e of decodeTransaction(tx, pid)) {
      const p = toPublic(e);
      const key = `${p.signature}:${p.kind}:${p.vault}`;
      if (s.entries.has(key)) continue;
      s.entries.set(key, p);
      s.entries.set(p.signature, p);
      added.push(p);
    }
    if (!added.some((a) => a.signature === tx.transaction.signatures[0])) s.entries.set(tx.transaction.signatures[0]!, { signature: tx.transaction.signatures[0]!, slot: tx.slot, blockTime: tx.blockTime ?? null, kind: "other", ok: !tx.meta?.err, challenge: false });
  }
  if (sigs[0]) s.newest = sigs[0];
  added.sort((a, b) => a.slot - b.slot);
  return added;
}

export async function refresh(maxAgeMs = 15_000): Promise<void> {
  const s = state();
  if (s.refreshing) return s.refreshing;
  if (s.loaded && Date.now() - s.lastRefresh < maxAgeMs) return;
  s.refreshing = (async () => {
    try {
      const added = await refreshIndex();
      if (s.loaded) for (const e of added) for (const l of s.listeners) l(e);
      s.loaded = true;
      s.lastRefresh = Date.now();
      if (added.length) s.statsAt = 0;
    } finally {
      s.refreshing = null;
    }
  })();
  return s.refreshing;
}

/** Distinct decoded events, newest first. */
export function events(filter?: (e: PublicEvent) => boolean, limit = 50): PublicEvent[] {
  const seen = new Set<string>();
  const out: PublicEvent[] = [];
  for (const e of state().entries.values()) {
    const k = `${e.signature}:${e.kind}:${e.vault}`;
    if (seen.has(k) || e.kind === "other") continue;
    seen.add(k);
    if (!filter || filter(e)) out.push(e);
  }
  return out.sort((a, b) => b.slot - a.slot).slice(0, limit);
}

export async function stats(): Promise<Stats> {
  const s = state();
  if (s.stats && Date.now() - s.statsAt < 30_000) return s.stats;
  if (s.statsPromise) return s.statsPromise;
  s.statsPromise = (async () => {
    try {
      await refresh(0).catch(() => {});
      const pid = programKey();
      let vaultsOpened = 0;
      let vaultsOpen = 0;
      let lamports = 0n;
      if (pid) {
        const accts = await s.conn.getProgramAccounts(pid, { filters: [{ dataSize: VAULT_SIZE }], commitment: "confirmed" });
        vaultsOpened = accts.length;
        for (const a of accts) {
          const v = decodeVault(new Uint8Array(a.account.data));
          if (!v.closed) {
            vaultsOpen++;
            lamports += BigInt(a.account.lamports);
          }
        }
      }
      const all = events(undefined, 1_000_000);
      const cv = challengeVault();
      let challengeLamports: string | null = null;
      if (cv) challengeLamports = String(await s.conn.getBalance(new PublicKey(cv), "confirmed"));
      const st: Stats = {
        network: NETWORK,
        programId: PROGRAM,
        vaultsOpened,
        vaultsOpen,
        lamportsSecured: lamports.toString(),
        withdrawals: all.filter((e) => e.ok && (e.kind === "withdraw-sol" || e.kind === "withdraw-token" || e.kind === "close-vault")).length,
        failedAttempts: all.filter((e) => e.kind === "refused").length,
        challengeLamports,
        challengeFailedAttempts: all.filter((e) => e.kind === "refused" && e.challenge).length,
        updatedAt: Date.now(),
        indexed: all.length,
      };
      s.stats = st;
      s.statsAt = Date.now();
      return st;
    } finally {
      s.statsPromise = null;
    }
  })();
  return s.statsPromise;
}

/** Subscribe to new program events. Starts the logsSubscribe and the backup poll on first use. */
export function subscribe(l: Listener): () => void {
  const s = state();
  s.listeners.add(l);
  ensureLive();
  return () => {
    s.listeners.delete(l);
  };
}

function ensureLive() {
  const s = state();
  const pid = programKey();
  if (!pid) return;
  if (!s.subscribed) {
    s.subscribed = true;
    try {
      s.conn.onLogs(
        pid,
        (_l: Logs) => {
          // the logs say something happened; the transaction itself is decoded from getTransaction
          setTimeout(() => refresh(0).catch(() => {}), 1200);
        },
        "confirmed",
      );
    } catch {
      // no websocket: the poll below still delivers events
    }
  }
  if (!s.poll) {
    s.poll = setInterval(() => {
      if (state().listeners.size > 0) refresh(10_000).catch(() => {});
    }, 12_000);
  }
}

/** Failed attempts against the challenge vault, newest first, with the fee payer that sent each. */
export async function challengeAttempts(limit = 50) {
  const s = state();
  const cv = challengeVault();
  const pid = programKey();
  if (!cv || !pid) return [];
  const sigs = await s.conn.getSignaturesForAddress(new PublicKey(cv), { limit: 200 }, "confirmed");
  const failed = sigs.filter((x) => x.err);
  const cache = (g as unknown as { __twokeyAttempts?: Map<string, { signer: string | null; error: string; errorCode: number | null }> });
  cache.__twokeyAttempts ??= new Map();
  const missing = failed.filter((x) => !cache.__twokeyAttempts!.has(x.signature)).map((x) => x.signature);
  for (const tx of missing.length ? await fetchTxs(s.conn, missing) : []) {
    const d = decodeTransaction(tx, pid)[0];
    cache.__twokeyAttempts.set(tx.transaction.signatures[0]!, {
      signer: tx.transaction.message.getAccountKeys().get(0)?.toBase58() ?? null,
      error: d?.error ?? JSON.stringify(tx.meta?.err),
      errorCode: d?.errorCode ?? null,
    });
  }
  return failed.slice(0, limit).map((x) => {
    const c = cache.__twokeyAttempts!.get(x.signature);
    return { signature: x.signature, slot: x.slot, blockTime: x.blockTime ?? null, signer: c?.signer ?? null, error: c?.error ?? JSON.stringify(x.err), errorCode: c?.errorCode ?? null };
  });
}
