/**
 * Reading Lean Key state and history from the chain: the vault account, the program's instructions
 * and its logs.
 */
import { PublicKey } from "@solana/web3.js";
import { readU64le } from "./bytes";
import { Action, decodeIntent, encodeIntent, type Intent } from "./intent";
import { IX_LEN, Op, PROGRAM_ERRORS } from "./instructions";
import { SIG_LEN, digits } from "./wots";

export const VAULT_SIZE = 91;
export const FLAG_CLOSED = 1;

export interface VaultState {
  version: number;
  bump: number;
  owner: PublicKey;
  vaultId: bigint;
  keyIndex: bigint;
  pkHash: Uint8Array;
  createdSlot: bigint;
  flags: number;
  closed: boolean;
}

export function decodeVault(data: Uint8Array): VaultState {
  if (data.length !== VAULT_SIZE) throw new Error(`a vault account is ${VAULT_SIZE} bytes, got ${data.length}`);
  if (data[0] !== 1) throw new Error("vault not initialized");
  return {
    version: data[0]!,
    bump: data[1]!,
    owner: new PublicKey(data.subarray(2, 34)),
    vaultId: readU64le(data, 34),
    keyIndex: readU64le(data, 42),
    pkHash: data.slice(50, 82),
    createdSlot: readU64le(data, 82),
    flags: data[90]!,
    closed: (data[90]! & FLAG_CLOSED) !== 0,
  };
}

/** Offset of the owner inside the vault account, for `getProgramAccounts` memcmp filters. */
export const VAULT_OWNER_OFFSET = 2;

export interface DecodedIx {
  op: Op;
  /** For the four withdrawal kinds: the intent the program will rebuild (needs the pre-state key index). */
  intent?: Intent;
  signature?: Uint8Array;
  vaultId?: bigint;
  pkHash0?: Uint8Array;
  decimals?: number;
}

/**
 * Decode a Lean Key instruction. `accounts` are its account keys in order; `keyIndex` is the vault's
 * key index before the instruction (from the logs or the vault's prior state).
 */
export function decodeInstruction(
  programId: PublicKey,
  data: Uint8Array,
  accounts: PublicKey[],
  keyIndex?: bigint,
): DecodedIx | null {
  if (data.length === 0) return null;
  const op = data[0] as Op;
  if (!(op in IX_LEN) || data.length !== IX_LEN[op]) return null;
  const k = keyIndex ?? 0n;
  switch (op) {
    case Op.InitVault:
      return { op, vaultId: readU64le(data, 1), pkHash0: data.slice(10, 42) };
    case Op.WithdrawSol:
      return {
        op,
        signature: data.slice(41, 41 + SIG_LEN),
        intent: {
          programId,
          vault: accounts[1]!,
          keyIndex: k,
          action: Action.WithdrawSol,
          asset: null,
          amount: readU64le(data, 1),
          destination: accounts[2]!,
          nextPkHash: data.slice(9, 41),
        },
      };
    case Op.WithdrawToken:
      return {
        op,
        decimals: data[9]!,
        signature: data.slice(42, 42 + SIG_LEN),
        intent: {
          programId,
          vault: accounts[1]!,
          keyIndex: k,
          action: Action.WithdrawToken,
          asset: accounts[4]!,
          amount: readU64le(data, 1),
          destination: accounts[3]!,
          nextPkHash: data.slice(10, 42),
        },
      };
    case Op.CloseTokenAccount:
    case Op.CloseVault:
      return {
        op,
        signature: data.slice(33, 33 + SIG_LEN),
        intent: {
          programId,
          vault: accounts[1]!,
          keyIndex: k,
          action: op === Op.CloseVault ? Action.CloseVault : Action.CloseTokenAccount,
          asset: null, // a token account's mint is read from its data; callers fill it in
          amount: 0n,
          destination: accounts[op === Op.CloseVault ? 2 : 3]!,
          nextPkHash: data.slice(1, 33),
        },
      };
  }
}

/** The 26 digit heights of a decoded withdrawal: what the site draws rising along its chains. */
export function signatureDigits(intent: Intent): number[] {
  return digits(encodeIntent(intent));
}

export interface ProgramEvent {
  kind: "opened" | "withdraw-sol" | "withdraw-token" | "close-token-account" | "close-vault";
  keyIndex: bigint;
  amount: bigint;
}

const EVENT_KIND: ProgramEvent["kind"][] = [
  "opened",
  "withdraw-sol",
  "withdraw-token",
  "close-token-account",
  "close-vault",
];

/**
 * The event a successful Lean Key instruction logs with `sol_log_64(action, key_index, amount, 0, 0)`,
 * printed by the runtime as `Program log: 0x1, 0x3, 0x3b9aca00, 0x0, 0x0`.
 */
export function parseEventLogs(logs: string[], programId: PublicKey): ProgramEvent[] {
  const out: ProgramEvent[] = [];
  const pid = programId.toBase58();
  let depth: string[] = [];
  for (const line of logs) {
    const inv = /^Program (\w+) invoke \[\d+\]$/.exec(line);
    if (inv) {
      depth.push(inv[1]!);
      continue;
    }
    if (/^Program \w+ (success|failed)/.test(line)) {
      depth.pop();
      continue;
    }
    if (depth[depth.length - 1] !== pid) continue;
    const m = /^Program log: 0x([0-9a-f]+), 0x([0-9a-f]+), 0x([0-9a-f]+), 0x0, 0x0$/.exec(line);
    if (!m) continue;
    const a = parseInt(m[1]!, 16);
    if (a > 4) continue;
    out.push({ kind: EVENT_KIND[a]!, keyIndex: BigInt("0x" + m[2]), amount: BigInt("0x" + m[3]) });
  }
  return out;
}

/** A readable reason for a failed Lean Key transaction, from its error and logs. */
export function explainError(err: unknown, logs: string[] = []): string {
  const s = typeof err === "string" ? err : JSON.stringify(err ?? "");
  const custom = /"Custom":\s*(\d+)/.exec(s) ?? /custom program error: 0x([0-9a-f]+)/i.exec(logs.join("\n"));
  if (custom) {
    const code = custom[0].includes("0x") ? parseInt(custom[1]!, 16) : Number(custom[1]);
    const e = PROGRAM_ERRORS[code];
    if (e) return `${e.name} (${code}): ${e.message}`;
    return `Program error ${code}`;
  }
  for (const line of logs) {
    const m = /failed: (.+)$/.exec(line);
    if (m) return m[1]!;
  }
  return s || "Transaction failed";
}

export { decodeIntent };
