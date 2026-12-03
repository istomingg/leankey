import { describe, expect, test } from "bun:test";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  Action, decodeIntent, encodeIntent, formatUnits, parseUnits, intentsEqual,
  generateSeed, seedToWords, wordsToSeed, encryptSeed, decryptSeed, quizPositions,
  vaultAddress, openVault, signWithdrawal, MemoryJournal, PendingIntentError,
  decodeVault, VAULT_SIZE, computeUnitsFor, Op, wots, PROGRAM_ID, group, seedMatchesVault,
} from "../src/index";

const programId = new PublicKey(PROGRAM_ID.localnet);

describe("intent", () => {
  const base = {
    programId, vault: Keypair.generate().publicKey, keyIndex: 7n, action: Action.WithdrawSol,
    asset: null, amount: 123_456_789n, destination: Keypair.generate().publicKey,
    nextPkHash: new Uint8Array(32).fill(9),
  };
  test("encodes to 193 bytes and decodes back", () => {
    const b = encodeIntent(base);
    expect(b.length).toBe(193);
    expect(intentsEqual(decodeIntent(b), base)).toBe(true);
  });
  test("token intents keep the mint", () => {
    const mint = Keypair.generate().publicKey;
    const i = { ...base, action: Action.WithdrawToken, asset: mint };
    expect(decodeIntent(encodeIntent(i)).asset?.equals(mint)).toBe(true);
  });
  test("units are exact", () => {
    expect(parseUnits("1.5", 9)).toBe(1_500_000_000n);
    expect(parseUnits("0.000000001", 9)).toBe(1n);
    expect(formatUnits(1_500_000_000n, 9)).toBe("1.5");
    expect(formatUnits(18446744073709551615n, 6).replace(/,/g, "")).toBe("18446744073709.551615");
    expect(() => parseUnits("0.0000000001", 9)).toThrow();
  });
});

describe("seed", () => {
  test("24 words round-trip", () => {
    const s = generateSeed();
    const w = seedToWords(s);
    expect(w.length).toBe(24);
    expect(wordsToSeed(w)).toEqual(s);
  });
  test("quiz positions are distinct", () => {
    const q = quizPositions();
    expect(new Set(q).size).toBe(3);
    for (const p of q) expect(p >= 0 && p < 24).toBe(true);
  });
  test("encrypted backup decrypts only with its password", async () => {
    const s = generateSeed();
    const enc = await encryptSeed(s, "correct horse battery");
    expect(await decryptSeed(enc, "correct horse battery")).toEqual(s);
    await expect(decryptSeed(enc, "wrong password")).rejects.toThrow();
  });
});

describe("vault", () => {
  test("PDA is deterministic and bound to owner and id", () => {
    const owner = Keypair.generate().publicKey;
    const [a] = vaultAddress(programId, owner, 0n);
    const [b] = vaultAddress(programId, owner, 0n);
    const [c] = vaultAddress(programId, owner, 1n);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
  });

  test("one key index signs one intent; the same intent may be retried", async () => {
    const owner = Keypair.generate().publicKey;
    const seed = generateSeed();
    const opened = openVault(seed, programId, owner, 0n);
    const journal = new MemoryJournal();
    const dest = Keypair.generate().publicKey;
    const req = {
      seed, programId, owner, vault: opened.vault, keyIndex: 0n,
      action: Action.WithdrawSol, amount: 1_000n, destination: dest,
    };
    const a = await signWithdrawal(req, journal);
    const again = await signWithdrawal(req, journal);
    expect(again.signature).toEqual(a.signature);
    await expect(signWithdrawal({ ...req, amount: 2_000n }, journal)).rejects.toBeInstanceOf(PendingIntentError);
    expect(wots.verify(
      { programId: programId.toBytes(), vault: opened.vault.toBytes(), keyIndex: 0n },
      a.intentBytes, a.signature, opened.pkHash0,
    )).toBe(true);
    // the next key the intent names is the seed's key at index 1
    expect(a.nextPkHash).toEqual(wots.pkHash(seed, { programId: programId.toBytes(), vault: opened.vault.toBytes(), keyIndex: 1n }));
  });

  test("compute units stay under the limit for the worst digits", () => {
    expect(computeUnitsFor(Op.WithdrawToken, 6375)).toBeLessThan(1_400_000);
  });

  test("vault decode rejects the wrong size", () => {
    expect(() => decodeVault(new Uint8Array(VAULT_SIZE - 1))).toThrow();
  });

  test("serial grouping", () => {
    expect(group("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });
});

describe("look-alike vaults", () => {
  test("only the seed that opened a vault matches its key hash", () => {
    const programId = new PublicKey("TwoKhewkScEnH75rbs9nC5ScrsFQT93DrHsSSZvpVHn");
    const owner = new PublicKey("6MYxzskeNrvpDJLtuyYubAvNrDM7m7c7fLbZxy7PcvG9");
    const mine = new Uint8Array(32).fill(7);
    const theirs = new Uint8Array(32).fill(9);
    const o = openVault(mine, programId, owner, 0n);
    const state = { keyIndex: 0n, pkHash: o.pkHash0 };
    expect(seedMatchesVault(mine, programId, o.vault, state)).toBe(true);
    expect(seedMatchesVault(theirs, programId, o.vault, state)).toBe(false);
    // same owner, same id, another seed: the same address but another key hash
    const fake = openVault(theirs, programId, owner, 0n);
    expect(fake.vault.equals(o.vault)).toBe(true);
    expect(seedMatchesVault(mine, programId, fake.vault, { keyIndex: 0n, pkHash: fake.pkHash0 })).toBe(false);
  });
});
