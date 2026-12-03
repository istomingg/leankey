// The TypeScript signer against the Lean specification, byte for byte.
// packages/core/test/vectors.json is `make vectors` output (program/Vectors.lean).
import { describe, expect, test } from "bun:test";
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import vectors from "./vectors.json";
import { fromHex, toHex, u64le } from "../src/bytes";
import * as wots from "../src/wots";
import { encodeIntent, TAG_INTENT, Action } from "../src/intent";

const programId = fromHex(vectors.program_id);
const vault = fromHex(vectors.vault);
const seed = fromHex(vectors.seed);
const ctx = (k: number | bigint): wots.KeyContext => ({ programId, vault, keyIndex: BigInt(k) });

describe("Lean vectors", () => {
  test("parameters", () => {
    expect(vectors.params).toEqual({
      n: wots.N, w: wots.W, msg_digits: wots.MSG_DIGITS, chains: wots.CHAINS,
      steps: wots.STEPS, signature_bytes: wots.SIG_LEN,
    });
  });

  test("domain tags", () => {
    expect(toHex(wots.TAG_F)).toBe(vectors.tags.F);
    expect(toHex(wots.TAG_SK)).toBe(vectors.tags.SK);
    expect(toHex(wots.TAG_PK)).toBe(vectors.tags.PK);
    expect(toHex(wots.TAG_MSG)).toBe(vectors.tags.MSG);
    expect(toHex(TAG_INTENT)).toBe(vectors.tags.INTENT);
  });

  test("SHA-256 matches (and is NIST's)", () => {
    expect(toHex(sha256(new Uint8Array()))).toBe(vectors.sha256_empty);
    expect(toHex(sha256(new TextEncoder().encode("abc")))).toBe(vectors.sha256_abc);
  });

  test("u64 little-endian", () => {
    for (const v of vectors.u64le) expect(toHex(u64le(BigInt(v.value)))).toBe(v.bytes);
  });

  test("seed derivation input", () => {
    expect(toHex(sha256(new TextEncoder().encode("TWOKEY vectors seed")))).toBe(vectors.seed);
  });

  test("one-time keys: secrets, chain ends, key hashes", () => {
    for (const k of vectors.keys) {
      const c = ctx(k.key_index);
      expect(toHex(wots.secretElement(seed, c, 0))).toBe(k.secret_0);
      expect(toHex(wots.secretElement(seed, c, 25))).toBe(k.secret_25);
      const ends = wots.publicEnds(seed, c);
      expect(toHex(ends[0]!)).toBe(k.end_0);
      expect(toHex(ends[25]!)).toBe(k.end_25);
      expect(toHex(wots.pkHash(seed, c))).toBe(k.pk_hash);
      expect(toHex(wots.pkHashOfEnds(vault, c.keyIndex, ends))).toBe(k.pk_hash);
    }
  });

  for (const v of vectors.intents) {
    test(`intent ${v.name}: encoding, digits, signature`, () => {
      const encoded = encodeIntent({
        programId: new PublicKey(programId),
        vault: new PublicKey(vault),
        keyIndex: BigInt(v.key_index),
        action: v.action as Action,
        asset: /^0+$/.test(v.asset) ? null : new PublicKey(fromHex(v.asset)),
        amount: BigInt(v.amount),
        destination: new PublicKey(fromHex(v.destination)),
        nextPkHash: fromHex(v.next_pk_hash),
      });
      expect(encoded.length).toBe(v.encoded_length);
      expect(toHex(encoded)).toBe(v.encoded);
      expect(wots.digits(encoded)).toEqual(v.digits);
      expect(wots.digits(encoded).slice(0, 24)).toEqual(v.msg_digits);
      expect(wots.verifySteps(encoded)).toBe(v.verify_steps);
      const c = ctx(v.key_index);
      const sig = wots.sign(seed, c, encoded);
      expect(toHex(sig)).toBe(v.signature);
      const pk = wots.pkHash(seed, c);
      expect(wots.verify(c, encoded, sig, pk)).toBe(v.verifies);
      expect(wots.verify(c, Uint8Array.from([...encoded, 0]), sig, pk)).toBe(v.verifies_other_intent);
    });
  }
});
