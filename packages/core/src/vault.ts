/**
 * High-level vault operations shared by the extension and the CLI: opening a vault, and making the
 * one-time signature for a withdrawal under the journal rule (one key index signs one intent, ever).
 */
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { equalBytes, toHex } from "./bytes";
import { Action, encodeIntent, type Intent } from "./intent";
import {
  closeTokenAccountIx,
  closeVaultIx,
  computeUnitsFor,
  initVaultIx,
  Op,
  OP_OF_ACTION,
  setComputeUnitLimit,
  withdrawSolIx,
  withdrawTokenIx,
} from "./instructions";
import { associatedTokenAddress, TOKEN_PROGRAM_ID, vaultAddress } from "./pda";
import { pkHash, sign, verifySteps, type KeyContext } from "./wots";

export function keyContext(programId: PublicKey, vault: PublicKey, keyIndex: bigint): KeyContext {
  return { programId: programId.toBytes(), vault: vault.toBytes(), keyIndex };
}

/**
 * Whether `seed` holds this vault's current one-time key. Anyone with the owner's Ed25519 key can
 * open vaults under that owner with a seed of their own: such a look-alike lists under the owner
 * like a real one, but its second key belongs to someone else. Check before depositing.
 */
export function seedMatchesVault(seed: Uint8Array, programId: PublicKey, vault: PublicKey, state: { keyIndex: bigint; pkHash: Uint8Array }): boolean {
  return equalBytes(pkHash(seed, keyContext(programId, vault, state.keyIndex)), state.pkHash);
}

/** Everything needed to open vault `vaultId` of `owner` with the PQ seed `seed`. */
export function openVault(seed: Uint8Array, programId: PublicKey, owner: PublicKey, vaultId: bigint) {
  const [vault] = vaultAddress(programId, owner, vaultId);
  const pkHash0 = pkHash(seed, keyContext(programId, vault, 0n));
  const { instruction, bump } = initVaultIx({ programId, owner, vaultId, pkHash0 });
  return { vault, bump, pkHash0, instruction };
}

/**
 * The journal of signed intents. Implementations: chrome.storage in the extension, a JSON file
 * next to the seed in the CLI. `get` returns the intent bytes signed for (vault, keyIndex), if any.
 */
export interface IntentJournal {
  get(vault: string, keyIndex: bigint): Promise<JournalEntry | undefined>;
  put(entry: JournalEntry): Promise<void>;
}

export interface JournalEntry {
  vault: string;
  keyIndex: string;
  intentHex: string;
  signatureHex: string;
  createdAt: number;
  /** Set once the chain shows the key rotated past this index. */
  settled?: boolean;
  txSignature?: string;
}

export class PendingIntentError extends Error {
  constructor(public entry: JournalEntry) {
    super(
      `Key #${entry.keyIndex} of this vault already signed a different intent. Only that intent can be sent (Retry); signing another one with the same one-time key would weaken it.`,
    );
  }
}

export interface WithdrawalRequest {
  seed: Uint8Array;
  programId: PublicKey;
  owner: PublicKey;
  vault: PublicKey;
  /** The vault's key index on chain right now. */
  keyIndex: bigint;
  action: Action;
  /** Mint for token actions; `null` for SOL and CloseVault. */
  mint?: PublicKey | null;
  tokenProgram?: PublicKey;
  decimals?: number;
  amount: bigint;
  /** Wallet that receives SOL, rent, or (for tokens) the recipient wallet. */
  destination: PublicKey;
  /** For tokens: an explicit destination token account (defaults to the recipient's ATA). */
  destinationTokenAccount?: PublicKey;
  /** For CloseTokenAccount: the vault's token account (defaults to the vault's ATA of `mint`). */
  vaultTokenAccount?: PublicKey;
}

export interface PreparedWithdrawal {
  intent: Intent;
  intentBytes: Uint8Array;
  nextPkHash: Uint8Array;
  signature: Uint8Array;
  instructions: TransactionInstruction[];
  computeUnits: number;
  steps: number;
}

/** The intent a request means, with the next key's hash filled in. */
export function buildIntent(r: WithdrawalRequest): { intent: Intent; extra: { vaultTokenAccount?: PublicKey; destinationTokenAccount?: PublicKey } } {
  const nextPkHash = pkHash(r.seed, keyContext(r.programId, r.vault, r.keyIndex + 1n));
  const tokenProgram = r.tokenProgram ?? TOKEN_PROGRAM_ID;
  let destination = r.destination;
  let asset: PublicKey | null = null;
  const extra: { vaultTokenAccount?: PublicKey; destinationTokenAccount?: PublicKey } = {};
  if (r.action === Action.WithdrawToken) {
    if (!r.mint) throw new Error("a token withdrawal needs a mint");
    asset = r.mint;
    extra.vaultTokenAccount = associatedTokenAddress(r.vault, r.mint, tokenProgram);
    destination = r.destinationTokenAccount ?? associatedTokenAddress(r.destination, r.mint, tokenProgram);
    extra.destinationTokenAccount = destination;
  } else if (r.action === Action.CloseTokenAccount) {
    if (!r.mint) throw new Error("closing a token account needs its mint");
    asset = r.mint;
    extra.vaultTokenAccount = r.vaultTokenAccount ?? associatedTokenAddress(r.vault, r.mint, tokenProgram);
  }
  const amount = r.action === Action.WithdrawSol || r.action === Action.WithdrawToken ? r.amount : 0n;
  return {
    intent: { programId: r.programId, vault: r.vault, keyIndex: r.keyIndex, action: r.action, asset, amount, destination, nextPkHash },
    extra,
  };
}

/** Instructions for an intent and its signature (or a placeholder, for simulation). */
export function instructionsFor(
  r: WithdrawalRequest,
  intent: Intent,
  signature: Uint8Array,
  extra: { vaultTokenAccount?: PublicKey; destinationTokenAccount?: PublicKey },
): { instructions: TransactionInstruction[]; computeUnits: number; steps: number } {
  const steps = verifySteps(encodeIntent(intent));
  const op = OP_OF_ACTION[intent.action];
  const computeUnits = computeUnitsFor(op, steps);
  const tokenProgram = r.tokenProgram ?? TOKEN_PROGRAM_ID;
  let main: TransactionInstruction;
  switch (intent.action) {
    case Action.WithdrawSol:
      main = withdrawSolIx({ programId: r.programId, owner: r.owner, vault: r.vault, destination: intent.destination, amount: intent.amount, nextPkHash: intent.nextPkHash, signature });
      break;
    case Action.WithdrawToken:
      main = withdrawTokenIx({
        programId: r.programId,
        owner: r.owner,
        vault: r.vault,
        vaultTokenAccount: extra.vaultTokenAccount!,
        destinationTokenAccount: intent.destination,
        mint: intent.asset!,
        tokenProgram,
        amount: intent.amount,
        decimals: r.decimals ?? 0,
        nextPkHash: intent.nextPkHash,
        signature,
      });
      break;
    case Action.CloseTokenAccount:
      main = closeTokenAccountIx({ programId: r.programId, owner: r.owner, vault: r.vault, vaultTokenAccount: extra.vaultTokenAccount!, destination: intent.destination, tokenProgram, nextPkHash: intent.nextPkHash, signature });
      break;
    case Action.CloseVault:
      main = closeVaultIx({ programId: r.programId, owner: r.owner, vault: r.vault, destination: intent.destination, nextPkHash: intent.nextPkHash, signature });
      break;
  }
  return { instructions: [setComputeUnitLimit(computeUnits), main], computeUnits, steps };
}

/**
 * Sign a withdrawal under the journal rule. If this key index already signed an intent, only that
 * very intent is signed again (the same bytes give the same signature); anything else throws
 * `PendingIntentError`. The journal entry is written before the signature is returned.
 */
export async function signWithdrawal(r: WithdrawalRequest, journal: IntentJournal): Promise<PreparedWithdrawal> {
  const { intent, extra } = buildIntent(r);
  const intentBytes = encodeIntent(intent);
  const existing = await journal.get(r.vault.toBase58(), r.keyIndex);
  if (existing && existing.intentHex !== toHex(intentBytes)) throw new PendingIntentError(existing);
  const signature = sign(r.seed, keyContext(r.programId, r.vault, r.keyIndex), intentBytes);
  if (!existing) {
    await journal.put({
      vault: r.vault.toBase58(),
      keyIndex: r.keyIndex.toString(),
      intentHex: toHex(intentBytes),
      signatureHex: toHex(signature),
      createdAt: Date.now(),
    });
  }
  const { instructions, computeUnits, steps } = instructionsFor(r, intent, signature, extra);
  return { intent, intentBytes, nextPkHash: intent.nextPkHash, signature, instructions, computeUnits, steps };
}

/** An in-memory journal, for tests. */
export class MemoryJournal implements IntentJournal {
  entries = new Map<string, JournalEntry>();
  async get(vault: string, keyIndex: bigint) {
    return this.entries.get(`${vault}:${keyIndex}`);
  }
  async put(e: JournalEntry) {
    this.entries.set(`${e.vault}:${e.keyIndex}`, e);
  }
}

export function sameBytes(a: Uint8Array, b: Uint8Array) {
  return equalBytes(a, b);
}

export { Op };
