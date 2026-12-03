/**
 * The intent: what one WOTS+ signature authorizes. 193 bytes:
 *
 *   "TWOKEY/v1/INTENT" (16) ‖ program_id (32) ‖ vault (32) ‖ key_index_le (8) ‖ action (1)
 *   ‖ asset (32: all zero for SOL, else the mint) ‖ amount_le (8) ‖ destination (32)
 *   ‖ next_pk_hash (32)
 *
 * There is no blockhash in it: re-sending the same intent with a fresh blockhash is safe, only the
 * Ed25519 signature covers the blockhash. The on-chain program rebuilds these bytes from what the
 * instruction will actually do, so a signature authorizes exactly one transfer and nothing else.
 */
import { PublicKey } from "@solana/web3.js";
import { ascii, concat, equalBytes, isZero, readU64le, toHex, u64le } from "./bytes";

export const TAG_INTENT = ascii("TWOKEY/v1/INTENT");
export const INTENT_LEN = 193;

export enum Action {
  WithdrawSol = 1,
  WithdrawToken = 2,
  CloseTokenAccount = 3,
  CloseVault = 4,
}

export const ACTION_NAME: Record<Action, string> = {
  [Action.WithdrawSol]: "Withdraw SOL",
  [Action.WithdrawToken]: "Withdraw token",
  [Action.CloseTokenAccount]: "Close token account",
  [Action.CloseVault]: "Close vault",
};

export interface Intent {
  programId: PublicKey;
  vault: PublicKey;
  keyIndex: bigint;
  action: Action;
  /** `null` for SOL, else the mint. */
  asset: PublicKey | null;
  /** Lamports or token base units; 0 for the closing actions. */
  amount: bigint;
  destination: PublicKey;
  nextPkHash: Uint8Array;
}

const ZERO32 = new Uint8Array(32);

export function encodeIntent(i: Intent): Uint8Array {
  if (i.nextPkHash.length !== 32) throw new Error("next_pk_hash must be 32 bytes");
  return concat(
    TAG_INTENT,
    i.programId.toBytes(),
    i.vault.toBytes(),
    u64le(i.keyIndex),
    Uint8Array.of(i.action),
    i.asset ? i.asset.toBytes() : ZERO32,
    u64le(i.amount),
    i.destination.toBytes(),
    i.nextPkHash,
  );
}

export function decodeIntent(b: Uint8Array): Intent {
  if (b.length !== INTENT_LEN) throw new Error(`intent must be ${INTENT_LEN} bytes`);
  if (!equalBytes(b.subarray(0, 16), TAG_INTENT)) throw new Error("not a Lean Key v1 intent");
  const action = b[88]! as Action;
  if (!(action in ACTION_NAME)) throw new Error(`unknown action ${action}`);
  const asset = b.subarray(89, 121);
  return {
    programId: new PublicKey(b.subarray(16, 48)),
    vault: new PublicKey(b.subarray(48, 80)),
    keyIndex: readU64le(b, 80),
    action,
    asset: isZero(asset) ? null : new PublicKey(asset),
    amount: readU64le(b, 121),
    destination: new PublicKey(b.subarray(129, 161)),
    nextPkHash: b.slice(161, 193),
  };
}

export function intentsEqual(a: Intent, b: Intent): boolean {
  return equalBytes(encodeIntent(a), encodeIntent(b));
}

/** Format base units with `decimals`, without floating point. */
export function formatUnits(amount: bigint, decimals: number): string {
  const neg = amount < 0n;
  const v = neg ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  let frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  const w = whole.toLocaleString("en-US");
  return `${neg ? "-" : ""}${w}${frac ? "." + frac : ""}`;
}

/** Parse a decimal string into base units, exactly. */
export function parseUnits(s: string, decimals: number): bigint {
  const t = s.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error("not a number");
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) throw new Error(`at most ${decimals} decimals`);
  return BigInt(w!) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export interface DescribeOptions {
  /** Symbol and decimals of the asset, when known. */
  symbol?: string;
  decimals?: number;
}

/** A plain-English line for confirmation screens: "Send 1.5 SOL to 7xKX…9fPq (key #3 → #4)". */
export function describeIntent(i: Intent, o: DescribeOptions = {}): string {
  const dest = i.destination.toBase58();
  const short = `${dest.slice(0, 4)}…${dest.slice(-4)}`;
  const keys = `key #${i.keyIndex} → #${i.keyIndex + 1n}`;
  switch (i.action) {
    case Action.WithdrawSol:
      return `Send ${formatUnits(i.amount, 9)} SOL to ${short} (${keys})`;
    case Action.WithdrawToken: {
      const sym = o.symbol ?? `${i.asset!.toBase58().slice(0, 4)}…`;
      const amt = o.decimals !== undefined ? formatUnits(i.amount, o.decimals) : `${i.amount} base units`;
      return `Send ${amt} ${sym} to token account ${short} (${keys})`;
    }
    case Action.CloseTokenAccount:
      return `Close the ${o.symbol ?? "token"} account, rent to ${short} (${keys})`;
    case Action.CloseVault:
      return `Close the vault: everything above rent to ${short} (${keys})`;
  }
}

/** A stable id for the intent journal. */
export function intentId(bytes: Uint8Array): string {
  return toHex(bytes.subarray(80, 88)) + ":" + toHex(bytes).slice(-16);
}
