/**
 * WOTS+ (Winternitz one-time signatures) exactly as the Lean specification (program/Twokey/Spec)
 * and the on-chain program define them. `make vectors` exports test vectors from Lean and
 * test/vectors.test.ts checks this file against them byte for byte.
 *
 * Parameters: n = 24 bytes, w = 256 (a digit is a byte), 24 message digits + 2 checksum digits
 * = 26 chains, each 255 steps long.
 *
 *   F(chain i, step j, x)  = SHA256("TWOKEY/v1/F" ‖ program ‖ vault ‖ k_le ‖ i ‖ j ‖ x)[0..24]
 *   sk[k][i]               = SHA256("TWOKEY/v1/SK" ‖ pq_seed ‖ vault ‖ k_le ‖ i)[0..24]
 *   end_i                  = F applied for steps 0..254 to sk[k][i]
 *   pk_hash[k]             = SHA256("TWOKEY/v1/PK" ‖ vault ‖ k_le ‖ end_0 ‖ … ‖ end_25)
 *   digits                 = SHA256("TWOKEY/v1/MSG" ‖ intent)[0..24], then Σ(255 − m_i) as 2 bytes BE
 *   signature element i    = F applied for steps 0..d_i−1 to sk[k][i]
 *   verify                 = walk each element from step d_i to 254, hash the ends, compare
 *
 * The vault address is part of the secret derivation, so one seed can serve many vaults without
 * ever revealing chain values of one vault's key in another's.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { ascii, concat, equalBytes, u64le } from "./bytes";

export const N = 24;
export const W = 256;
export const MSG_DIGITS = 24;
export const CHECKSUM_DIGITS = 2;
export const CHAINS = MSG_DIGITS + CHECKSUM_DIGITS; // 26
export const STEPS = 255;
export const SIG_LEN = CHAINS * N; // 624

export const TAG_F = ascii("TWOKEY/v1/F");
export const TAG_SK = ascii("TWOKEY/v1/SK");
export const TAG_PK = ascii("TWOKEY/v1/PK");
export const TAG_MSG = ascii("TWOKEY/v1/MSG");

/** What every hash of one key is bound to: the program, the vault and the key index. */
export interface KeyContext {
  programId: Uint8Array; // 32
  vault: Uint8Array; // 32
  keyIndex: bigint;
}

/** A reusable F input buffer: prefix filled once, chain/step/x rewritten per hash. */
class FHasher {
  private buf = new Uint8Array(109);
  constructor(ctx: KeyContext) {
    this.buf.set(TAG_F, 0);
    this.buf.set(ctx.programId, 11);
    this.buf.set(ctx.vault, 43);
    this.buf.set(u64le(ctx.keyIndex), 75);
  }
  /** Walk `x` along chain `i` from step `start` for `steps` steps. */
  walk(i: number, x: Uint8Array, start: number, steps: number): Uint8Array {
    const b = this.buf;
    b[83] = i;
    let cur = x;
    for (let j = start; j < start + steps; j++) {
      b[84] = j;
      b.set(cur, 85);
      cur = sha256(b).subarray(0, N);
    }
    return Uint8Array.from(cur);
  }
}

export function secretElement(seed: Uint8Array, ctx: KeyContext, i: number): Uint8Array {
  return sha256(concat(TAG_SK, seed, ctx.vault, u64le(ctx.keyIndex), Uint8Array.of(i))).slice(0, N);
}

/** The 26 chain ends: the one-time public key of index `ctx.keyIndex`. */
export function publicEnds(seed: Uint8Array, ctx: KeyContext): Uint8Array[] {
  const f = new FHasher(ctx);
  const ends: Uint8Array[] = [];
  for (let i = 0; i < CHAINS; i++) ends.push(f.walk(i, secretElement(seed, ctx, i), 0, STEPS));
  return ends;
}

export function pkHashOfEnds(vault: Uint8Array, keyIndex: bigint, ends: Uint8Array[]): Uint8Array {
  return sha256(concat(TAG_PK, vault, u64le(keyIndex), ...ends));
}

/** The hash of one-time public key `ctx.keyIndex`, as the vault stores it. */
export function pkHash(seed: Uint8Array, ctx: KeyContext): Uint8Array {
  return pkHashOfEnds(ctx.vault, ctx.keyIndex, publicEnds(seed, ctx));
}

/** The 24 message digits and the 2 checksum digits of an intent. */
export function digits(intent: Uint8Array): number[] {
  const m = sha256(concat(TAG_MSG, intent)).subarray(0, MSG_DIGITS);
  const d = Array.from(m);
  let csum = 0;
  for (const x of d) csum += 255 - x;
  d.push(csum >> 8, csum & 0xff);
  return d;
}

/** Hashes the verifier will compute: Σ(255 − d_i). It decides the compute units. */
export function verifySteps(intent: Uint8Array): number {
  return digits(intent).reduce((s, d) => s + (STEPS - d), 0);
}

export function sign(seed: Uint8Array, ctx: KeyContext, intent: Uint8Array): Uint8Array {
  const d = digits(intent);
  const f = new FHasher(ctx);
  const sig = new Uint8Array(SIG_LEN);
  for (let i = 0; i < CHAINS; i++) sig.set(f.walk(i, secretElement(seed, ctx, i), 0, d[i]!), i * N);
  return sig;
}

/** The ends a signature leads to (whatever the signature, valid or not). */
export function recoverEnds(ctx: KeyContext, intent: Uint8Array, sig: Uint8Array): Uint8Array[] {
  if (sig.length !== SIG_LEN) throw new Error(`WOTS+ signature must be ${SIG_LEN} bytes`);
  const d = digits(intent);
  const f = new FHasher(ctx);
  const ends: Uint8Array[] = [];
  for (let i = 0; i < CHAINS; i++) ends.push(f.walk(i, sig.subarray(i * N, (i + 1) * N), d[i]!, STEPS - d[i]!));
  return ends;
}

export function verify(ctx: KeyContext, intent: Uint8Array, sig: Uint8Array, expectedPkHash: Uint8Array): boolean {
  if (sig.length !== SIG_LEN) return false;
  return equalBytes(pkHashOfEnds(ctx.vault, ctx.keyIndex, recoverEnds(ctx, intent, sig)), expectedPkHash);
}

/** A signature that will not verify, for simulating a withdrawal without revealing anything. */
export function placeholderSignature(): Uint8Array {
  return new Uint8Array(SIG_LEN);
}
