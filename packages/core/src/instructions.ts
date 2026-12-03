/**
 * Instructions of the Lean Key program (program/Twokey/Program.lean), and the compute budget a
 * withdrawal needs. Byte layouts match the program exactly; test/instructions.test.ts and the
 * LiteSVM tests check them against the compiled .so.
 */
import { Buffer } from "buffer";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { concat, u64le } from "./bytes";
import { Action } from "./intent";
import { COMPUTE_BUDGET_PROGRAM_ID, TOKEN_PROGRAM_ID, vaultAddress } from "./pda";
import { SIG_LEN } from "./wots";

export enum Op {
  InitVault = 0,
  WithdrawSol = 1,
  WithdrawToken = 2,
  CloseTokenAccount = 3,
  CloseVault = 4,
}

export const IX_LEN: Record<Op, number> = {
  [Op.InitVault]: 42,
  [Op.WithdrawSol]: 665,
  [Op.WithdrawToken]: 666,
  [Op.CloseTokenAccount]: 657,
  [Op.CloseVault]: 657,
};

/** Custom program errors (`custom program error: 0x1771` = 6001, …). */
export const PROGRAM_ERRORS: Record<number, { name: string; message: string }> = {
  6001: { name: "NotOwner", message: "The signer is not this vault's owner." },
  6002: { name: "NotVault", message: "That account is not an open Lean Key vault." },
  6003: { name: "AlreadyOpen", message: "A vault already exists at this address." },
  6004: { name: "BadAddress", message: "The vault address does not match its seeds." },
  6005: { name: "BadSignature", message: "The hash signature does not match the vault's current one-time key." },
  6006: { name: "BelowRent", message: "The vault must keep its rent-exempt minimum." },
  6007: { name: "TransferHook", message: "Mints with a transfer hook are not supported in v1." },
  6008: { name: "BadTokenAccount", message: "A token account is not what the intent needs: wrong token program, too short, a different mint, or not owned by the vault." },
  6009: { name: "BadMint", message: "The mint is not a mint of this token program, is too short, or has a malformed transfer-hook extension." },
  6010: { name: "ZeroAmount", message: "The amount must be greater than zero." },
  6011: { name: "ZeroNextKey", message: "The next key hash must not be empty." },
};

/** Builtin errors lean-svm returns, by their high 32-bit code. */
export const BUILTIN_ERRORS: Record<string, string> = {
  MissingRequiredSignature: "The owner's wallet signature is missing.",
  InvalidAccountData: "An account is not what the instruction expects.",
  InvalidInstructionData: "The instruction data is malformed.",
  NotEnoughAccountKeys: "The instruction has the wrong number of accounts.",
  IncorrectProgramId: "Unsupported token program.",
  ArithmeticOverflow: "Arithmetic overflow.",
};

/**
 * Compute units, measured in LiteSVM (program/build/measurements.json): about 158 CU per hash step
 * (one `sol_sha256` of 109 bytes and the loop around it) plus a fixed part per instruction. The
 * verifier walks Σ(255 − d_i) = 255 × (⌊checksum / 256⌋ + 2) steps: 510 to 6,375.
 */
export const CU_PER_STEP = 158;
export const CU_FIXED: Record<Exclude<Op, Op.InitVault>, number> = {
  [Op.WithdrawSol]: 3_400,
  [Op.WithdrawToken]: 7_000,
  [Op.CloseTokenAccount]: 6_500,
  [Op.CloseVault]: 3_400,
};
export const CU_INIT = 10_000;
export const CU_MAX = 1_400_000;

export function computeUnitsFor(op: Exclude<Op, Op.InitVault>, steps: number): number {
  return Math.min(CU_MAX, Math.ceil((CU_FIXED[op] + steps * CU_PER_STEP) * 1.05) + 2_000);
}

export function setComputeUnitLimit(units: number): TransactionInstruction {
  const data = new Uint8Array(5);
  data[0] = 2;
  new DataView(data.buffer).setUint32(1, units, true);
  return new TransactionInstruction({ programId: COMPUTE_BUDGET_PROGRAM_ID, keys: [], data: Buffer.from(data) });
}

export function setComputeUnitPrice(microLamports: bigint): TransactionInstruction {
  return new TransactionInstruction({
    programId: COMPUTE_BUDGET_PROGRAM_ID,
    keys: [],
    data: Buffer.from(concat(Uint8Array.of(3), u64le(microLamports))),
  });
}

const ix = (programId: PublicKey, keys: TransactionInstruction["keys"], data: Uint8Array) =>
  new TransactionInstruction({ programId, keys, data: Buffer.from(data) });

export function initVaultIx(p: { programId: PublicKey; owner: PublicKey; vaultId: bigint; pkHash0: Uint8Array }) {
  const [vault, bump] = vaultAddress(p.programId, p.owner, p.vaultId);
  if (p.pkHash0.length !== 32) throw new Error("pk_hash_0 must be 32 bytes");
  const data = concat(Uint8Array.of(Op.InitVault), u64le(p.vaultId), Uint8Array.of(bump), p.pkHash0);
  return {
    vault,
    bump,
    instruction: ix(
      p.programId,
      [
        { pubkey: p.owner, isSigner: true, isWritable: true },
        { pubkey: vault, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    ),
  };
}

function checkSig(sig: Uint8Array, next: Uint8Array) {
  if (sig.length !== SIG_LEN) throw new Error(`WOTS+ signature must be ${SIG_LEN} bytes`);
  if (next.length !== 32) throw new Error("next_pk_hash must be 32 bytes");
}

export function withdrawSolIx(p: {
  programId: PublicKey;
  owner: PublicKey;
  vault: PublicKey;
  destination: PublicKey;
  amount: bigint;
  nextPkHash: Uint8Array;
  signature: Uint8Array;
}) {
  checkSig(p.signature, p.nextPkHash);
  const data = concat(Uint8Array.of(Op.WithdrawSol), u64le(p.amount), p.nextPkHash, p.signature);
  return ix(
    p.programId,
    [
      { pubkey: p.owner, isSigner: true, isWritable: p.destination.equals(p.owner) },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.destination, isSigner: false, isWritable: true },
    ],
    data,
  );
}

export function withdrawTokenIx(p: {
  programId: PublicKey;
  owner: PublicKey;
  vault: PublicKey;
  vaultTokenAccount: PublicKey;
  destinationTokenAccount: PublicKey;
  mint: PublicKey;
  tokenProgram?: PublicKey;
  amount: bigint;
  decimals: number;
  nextPkHash: Uint8Array;
  signature: Uint8Array;
}) {
  checkSig(p.signature, p.nextPkHash);
  const data = concat(
    Uint8Array.of(Op.WithdrawToken),
    u64le(p.amount),
    Uint8Array.of(p.decimals),
    p.nextPkHash,
    p.signature,
  );
  return ix(
    p.programId,
    [
      { pubkey: p.owner, isSigner: true, isWritable: false },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.vaultTokenAccount, isSigner: false, isWritable: true },
      { pubkey: p.destinationTokenAccount, isSigner: false, isWritable: true },
      { pubkey: p.mint, isSigner: false, isWritable: false },
      { pubkey: p.tokenProgram ?? TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  );
}

export function closeTokenAccountIx(p: {
  programId: PublicKey;
  owner: PublicKey;
  vault: PublicKey;
  vaultTokenAccount: PublicKey;
  destination: PublicKey;
  tokenProgram?: PublicKey;
  nextPkHash: Uint8Array;
  signature: Uint8Array;
}) {
  checkSig(p.signature, p.nextPkHash);
  const data = concat(Uint8Array.of(Op.CloseTokenAccount), p.nextPkHash, p.signature);
  return ix(
    p.programId,
    [
      { pubkey: p.owner, isSigner: true, isWritable: p.destination.equals(p.owner) },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.vaultTokenAccount, isSigner: false, isWritable: true },
      { pubkey: p.destination, isSigner: false, isWritable: true },
      { pubkey: p.tokenProgram ?? TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  );
}

export function closeVaultIx(p: {
  programId: PublicKey;
  owner: PublicKey;
  vault: PublicKey;
  destination: PublicKey;
  nextPkHash: Uint8Array;
  signature: Uint8Array;
}) {
  checkSig(p.signature, p.nextPkHash);
  const data = concat(Uint8Array.of(Op.CloseVault), p.nextPkHash, p.signature);
  return ix(
    p.programId,
    [
      { pubkey: p.owner, isSigner: true, isWritable: p.destination.equals(p.owner) },
      { pubkey: p.vault, isSigner: false, isWritable: true },
      { pubkey: p.destination, isSigner: false, isWritable: true },
    ],
    data,
  );
}

export const OP_OF_ACTION: Record<Action, Exclude<Op, Op.InitVault>> = {
  [Action.WithdrawSol]: Op.WithdrawSol,
  [Action.WithdrawToken]: Op.WithdrawToken,
  [Action.CloseTokenAccount]: Op.CloseTokenAccount,
  [Action.CloseVault]: Op.CloseVault,
};
