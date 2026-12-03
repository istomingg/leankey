/**
 * The compiled program against the Lean specification: a vault holding the vectors' one-time key
 * (program/Vectors.lean) accepts exactly the signature the specification computed, and nothing else.
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";
import { Keypair, PublicKey } from "@solana/web3.js";
import { fromHex, u64le, withdrawSolIx, setComputeUnitLimit, decodeVault, CU_MAX } from "@twokey/core";
import vectors from "../build/vectors.json";
import { Env, PROGRAM_ID } from "./harness";

const vault = new PublicKey(fromHex(vectors.vault));
const destination = new PublicKey(fromHex(vectors.destination));
const v = vectors.intents.find((i) => i.name === "withdraw_sol")!;
const key0 = vectors.keys.find((k) => k.key_index === 0)!;

function setup() {
  expect(fromHex(vectors.program_id)).toEqual(PROGRAM_ID.toBytes());
  const env = new Env();
  const owner = env.funded();
  const data = new Uint8Array(91);
  data[0] = 1; // version
  data[1] = 255; // bump (not re-derived after InitVault)
  data.set(owner.publicKey.toBytes(), 2);
  data.set(u64le(0n), 34);
  data.set(u64le(0n), 42); // key index 0
  data.set(fromHex(key0.pk_hash), 50);
  env.svm.setAccount({
    address: address(vault.toBase58()),
    lamports: 10_000_000_000n,
    programAddress: address(PROGRAM_ID.toBase58()),
    data,
    executable: false,
    space: 91n,
  } as never);
  return { env, owner };
}

const ix = (owner: Keypair, sig: Uint8Array, amount = BigInt(v.amount)) => [
  setComputeUnitLimit(CU_MAX),
  withdrawSolIx({
    programId: PROGRAM_ID, owner: owner.publicKey, vault, destination,
    amount, nextPkHash: fromHex(v.next_pk_hash), signature: sig,
  }),
];

describe("the .so against the Lean specification's vectors", () => {
  test("accepts the signature Lean computed and rotates to Lean's next key", () => {
    const { env, owner } = setup();
    const r = env.send(ix(owner, fromHex(v.signature)), [owner]);
    expect(r.err).toBe("");
    expect(r.ok).toBe(true);
    expect(env.balance(destination)).toBe(BigInt(v.amount));
    const after = decodeVault(env.data(vault)!);
    expect(after.keyIndex).toBe(1n);
    expect(Buffer.from(after.pkHash).toString("hex")).toBe(vectors.keys.find((k) => k.key_index === 1)!.pk_hash);
  });

  test("refuses the same signature for another amount", () => {
    const { env, owner } = setup();
    const r = env.send(ix(owner, fromHex(v.signature), BigInt(v.amount) + 1n), [owner]);
    expect(r.ok).toBe(false);
    expect(r.err).toContain("6005");
  });

  test("refuses the signature with one byte changed", () => {
    const { env, owner } = setup();
    const sig = fromHex(v.signature);
    sig[300] ^= 1;
    const r = env.send(ix(owner, sig), [owner]);
    expect(r.ok).toBe(false);
  });
});
