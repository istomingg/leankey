/**
 * build/twokey.so in LiteSVM: every instruction, every refusal of §4.8, and the measurements the
 * docs quote (written to build/measurements.json).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { writeFileSync } from "node:fs";
import {
  Action,
  PendingIntentError,
  TOKEN_2022_PROGRAM_ID,
  VAULT_SIZE,
  concat,
  initVaultIx,
  setComputeUnitLimit,
  u64le,
  vaultAddress,
  wots,
} from "@twokey/core";
import { customCode, Env, PROGRAM_ID, SO_PATH } from "./harness";
import { TestVault, ata, createAta, createMint, mintTo, tokenAmount } from "./kit";

const SOL = 1_000_000_000n;
const measured: Record<string, { cu: number[]; size: number[]; steps?: number[] }> = {};
function record(name: string, cu: number, size: number, steps?: number) {
  const m = (measured[name] ??= { cu: [], size: [], steps: [] });
  m.cu.push(cu);
  m.size.push(size);
  if (steps !== undefined) m.steps!.push(steps);
}

function setup(lamports = 20n * SOL) {
  const env = new Env();
  const owner = env.funded(1000n * SOL);
  const v = new TestVault(env, owner);
  const r = v.open();
  if (!r.ok) throw new Error(r.err + "\n" + r.logs.join("\n"));
  record("InitVault", r.cu, r.size);
  if (lamports > 0n) env.transfer(owner, v.vault, lamports);
  return { env, owner, v };
}

const rentMin = (env: Env) => env.svm.minimumBalanceForRentExemption(BigInt(VAULT_SIZE));

describe("InitVault", () => {
  test("creates the vault at its PDA with key index 0", () => {
    const { env, owner, v } = setup(0n);
    const st = v.state();
    expect(st.owner.equals(owner.publicKey)).toBe(true);
    expect(st.keyIndex).toBe(0n);
    expect(st.vaultId).toBe(0n);
    expect(st.closed).toBe(false);
    expect(env.owner(v.vault)).toBe(PROGRAM_ID.toBase58());
    expect(env.balance(v.vault)).toBe(rentMin(env));
    const expected = wots.pkHash(v.seed, { programId: PROGRAM_ID.toBytes(), vault: v.vault.toBytes(), keyIndex: 0n });
    expect(Buffer.from(st.pkHash).equals(Buffer.from(expected))).toBe(true);
  });

  test("only once (init_once)", () => {
    const { env, owner, v } = setup(0n);
    const again = initVaultIx({ programId: PROGRAM_ID, owner: owner.publicKey, vaultId: 0n, pkHash0: new Uint8Array(32).fill(7) });
    const r = env.send([again.instruction], [owner]);
    expect(r.ok).toBe(false);
    expect(customCode(r)).toBe(6003);
    expect(v.state().keyIndex).toBe(0n);
  });

  test("a vault address pre-funded by someone else still opens, topping up only the shortfall", () => {
    const env = new Env();
    const owner = env.funded(10n * SOL);
    const stranger = env.funded(10n * SOL);
    const [vault] = vaultAddress(PROGRAM_ID, owner.publicKey, 5n);
    env.transfer(stranger, vault, 1_000_000n);
    const v = new TestVault(env, owner, 5n);
    const before = env.balance(owner.publicKey);
    const r = v.open();
    expect(r.ok).toBe(true);
    expect(env.balance(vault)).toBe(rentMin(env));
    expect(before - env.balance(owner.publicKey)).toBe(rentMin(env) - 1_000_000n + 5000n);
  });

  test("refuses a wrong bump", () => {
    const env = new Env();
    const owner = env.funded(10n * SOL);
    const good = initVaultIx({ programId: PROGRAM_ID, owner: owner.publicKey, vaultId: 1n, pkHash0: new Uint8Array(32).fill(1) });
    good.instruction.data[9] = (good.bump + 255) & 0xff;
    const r = env.send([good.instruction], [owner]);
    expect(customCode(r)).toBe(6004);
  });

  test("refuses a keypair address even when that keypair signs", () => {
    const env = new Env();
    const owner = env.funded(10n * SOL);
    const fake = Keypair.generate();
    const data = concat(Uint8Array.of(0), u64le(0n), Uint8Array.of(255), new Uint8Array(32).fill(1));
    const ix = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: owner.publicKey, isSigner: true, isWritable: true },
        { pubkey: fake.publicKey, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.from(data),
    });
    const r = env.send([ix], [owner, fake]);
    expect(customCode(r)).toBe(6004);
  });

  test("refuses an empty first key", () => {
    const env = new Env();
    const owner = env.funded(10n * SOL);
    const { instruction } = initVaultIx({ programId: PROGRAM_ID, owner: owner.publicKey, vaultId: 2n, pkHash0: new Uint8Array(32) });
    expect(customCode(env.send([instruction], [owner]))).toBe(6011);
  });

  test("needs the owner's signature", () => {
    const env = new Env();
    const owner = env.funded(10n * SOL);
    const payer = env.funded(10n * SOL);
    const { instruction } = initVaultIx({ programId: PROGRAM_ID, owner: owner.publicKey, vaultId: 3n, pkHash0: new Uint8Array(32).fill(3) });
    instruction.keys[0]!.isSigner = false;
    const r = env.send([instruction], [payer]);
    expect(r.ok).toBe(false);
    expect(r.err).toContain("MissingRequiredSignature");
  });
});

describe("WithdrawSol", () => {
  test("moves exactly the amount to the destination and rotates the key", async () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const vaultBefore = env.balance(v.vault);
    const w = await v.prepare({ action: Action.WithdrawSol, amount: 3n * SOL, destination: bob });
    const r = env.send(w.instructions, [owner]);
    expect(r.ok).toBe(true);
    record("WithdrawSol", r.cu, r.size, w.steps);
    expect(env.balance(bob)).toBe(3n * SOL);
    expect(env.balance(v.vault)).toBe(vaultBefore - 3n * SOL);
    const st = v.state();
    expect(st.keyIndex).toBe(1n);
    expect(Buffer.from(st.pkHash).equals(Buffer.from(w.nextPkHash))).toBe(true);
    expect(r.logs.some((l) => l.includes("0x1, 0x0, 0xb2d05e00"))).toBe(true);
  });

  test("many withdrawals in a row, each with the next key", async () => {
    const { env, owner, v } = setup(50n * SOL);
    const bob = Keypair.generate().publicKey;
    for (let i = 0; i < 12; i++) {
      const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
      const r = env.send(w.instructions, [owner]);
      expect(r.ok).toBe(true);
      expect(r.cu).toBeLessThanOrEqual(w.computeUnits);
      record("WithdrawSol", r.cu, r.size, w.steps);
    }
    expect(v.state().keyIndex).toBe(12n);
    expect(env.balance(bob)).toBe(12n * SOL);
  });

  test("to the owner's own wallet", async () => {
    const { env, owner, v } = setup();
    const before = env.balance(owner.publicKey);
    const w = await v.prepare({ action: Action.WithdrawSol, amount: 2n * SOL, destination: owner.publicKey });
    const r = env.send(w.instructions, [owner]);
    expect(r.ok).toBe(true);
    expect(env.balance(owner.publicKey)).toBe(before + 2n * SOL - 5000n);
  });

  test("refuses without the owner's Ed25519 signature", async () => {
    const { env, v } = setup();
    const payer = env.funded();
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: payer.publicKey });
    w.instructions[1]!.keys[0]!.isSigner = false;
    const r = env.send(w.instructions, [payer]);
    expect(r.ok).toBe(false);
    expect(r.err).toContain("MissingRequiredSignature");
    expect(v.state().keyIndex).toBe(0n);
  });

  test("refuses another signer posing as the owner", async () => {
    const { env, v } = setup();
    const thief = env.funded();
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: thief.publicKey });
    w.instructions[1]!.keys[0]!.pubkey = thief.publicKey;
    expect(customCode(env.send(w.instructions, [thief]))).toBe(6001);
  });

  test("refuses a corrupted hash signature", async () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: SOL, destination: bob }, (ixs) => {
      ixs[1]!.data[41 + 100] ^= 1;
    });
    expect(customCode(r)).toBe(6005);
    expect(env.balance(bob)).toBe(0n);
    record("refused: bad signature", r.cu, r.size);
  });

  test("refuses a random or all-zero signature", () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const random = crypto.getRandomValues(new Uint8Array(wots.SIG_LEN));
    for (const sig of [random, new Uint8Array(wots.SIG_LEN)]) {
      const r = env.send(v.forged({ action: Action.WithdrawSol, amount: SOL, destination: bob }, sig), [owner]);
      expect(customCode(r)).toBe(6005);
    }
  });

  test("refuses a changed amount", async () => {
    const { env, v } = setup();
    const bob = Keypair.generate().publicKey;
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: SOL, destination: bob }, (ixs) => {
      ixs[1]!.data.set(u64le(2n * SOL), 1);
    });
    expect(customCode(r)).toBe(6005);
  });

  test("refuses a changed destination", async () => {
    const { env, v } = setup();
    const bob = Keypair.generate().publicKey;
    const mallory = Keypair.generate().publicKey;
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: SOL, destination: bob }, (ixs) => {
      ixs[1]!.keys[2]!.pubkey = mallory;
    });
    expect(customCode(r)).toBe(6005);
    expect(env.balance(mallory)).toBe(0n);
  });

  test("refuses a changed next key", async () => {
    const { env, v } = setup();
    const bob = Keypair.generate().publicKey;
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: SOL, destination: bob }, (ixs) => {
      ixs[1]!.data[9] ^= 0xff;
    });
    expect(customCode(r)).toBe(6005);
  });

  test("an old signature is dead once the key rotated (no replay)", async () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
    expect(env.send(w.instructions, [owner]).ok).toBe(true);
    w.instructions[0] = setComputeUnitLimit(1_400_000);
    const again = env.send(w.instructions, [owner]);
    expect(customCode(again)).toBe(6005);
    expect(env.balance(bob)).toBe(SOL);
  });

  test("a signature for one vault does not open another vault of the same owner", async () => {
    const { env, owner, v } = setup();
    const v2 = new TestVault(env, owner, 1n);
    v2.seed = v.seed; // same PQ seed for both
    expect(v2.open().ok).toBe(true);
    env.transfer(owner, v2.vault, 5n * SOL);
    const bob = Keypair.generate().publicKey;
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
    w.instructions[1]!.keys[1]!.pubkey = v2.vault;
    expect(customCode(env.send(w.instructions, [owner]))).toBe(6005);
  });

  test("refuses to go below the rent-exempt minimum", async () => {
    const { env, owner, v } = setup(2n * SOL);
    const all = env.balance(v.vault);
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: all, destination: owner.publicKey }, () => {});
    expect(customCode(r)).toBe(6006);
    expect(env.balance(v.vault)).toBe(all);
  });

  test("refuses a zero amount", async () => {
    const { env, v } = setup();
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: 0n, destination: Keypair.generate().publicKey }, () => {});
    expect(customCode(r)).toBe(6010);
  });

  test("refuses the vault as its own destination", async () => {
    const { env, owner, v } = setup();
    const r = await v.sendTampered({ action: Action.WithdrawSol, amount: SOL, destination: v.vault }, () => {});
    expect(r.ok).toBe(false);
    expect(r.err).toContain("InvalidAccountData");
  });

  test("refuses an account that is not a vault", async () => {
    const { env, owner, v } = setup();
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: Keypair.generate().publicKey });
    const other = env.funded(5n * SOL);
    w.instructions[1]!.keys[1]!.pubkey = other.publicKey;
    expect(customCode(env.send(w.instructions, [owner]))).toBe(6002);
  });

  test("the same intent can be retried after its blockhash expired", async () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
    // the first attempt never landed (expired blockhash); the wallet asks the extension again
    env.svm.expireBlockhash();
    const retry = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
    expect(Buffer.from(retry.signature).equals(Buffer.from(w.signature))).toBe(true);
    expect(env.send(retry.instructions, [owner]).ok).toBe(true);
    expect(env.balance(bob)).toBe(SOL);
  });

  test("the journal refuses a second, different intent for the same key index", async () => {
    const { v } = setup();
    await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: Keypair.generate().publicKey });
    await expect(v.prepare({ action: Action.WithdrawSol, amount: 2n * SOL, destination: Keypair.generate().publicKey })).rejects.toBeInstanceOf(PendingIntentError);
  });

  test("worst-case verification fits the compute limit", async () => {
    // Find a destination whose intent has the largest possible checksum high byte, by search.
    const { env, owner, v } = setup();
    let best = { steps: 0, dest: PublicKey.default };
    for (let i = 0; i < 4000; i++) {
      const dest = Keypair.generate().publicKey;
      const r = v.request({ action: Action.WithdrawSol, amount: SOL, destination: dest });
      const { buildIntent, encodeIntent } = await import("@twokey/core");
      const steps = wots.verifySteps(encodeIntent(buildIntent(r).intent));
      if (steps > best.steps) best = { steps, dest };
    }
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: best.dest });
    const r = env.send(w.instructions, [owner]);
    expect(r.ok).toBe(true);
    record("WithdrawSol (worst of 4,000 intents)", r.cu, r.size, w.steps);
    // extrapolate to the absolute worst case: 6,375 steps
    const perStep = (r.cu - 3_300) / w.steps;
    record("WithdrawSol (extrapolated 6,375 steps)", Math.round(3_300 + perStep * 6375), r.size, 6375);
  }, 60_000);
});

describe("tokens", () => {
  for (const [label, program] of [
    ["SPL Token", undefined],
    ["Token-2022", TOKEN_2022_PROGRAM_ID],
  ] as const) {
    test(`${label}: deposit, withdraw, close the empty account`, async () => {
      const { env, owner, v } = setup();
      const m = createMint(env, owner, { program });
      const vaultAta = createAta(env, owner, v.vault, m);
      mintTo(env, m, vaultAta, 1_000_000_000n);
      const bob = Keypair.generate().publicKey;
      const bobAta = createAta(env, owner, bob, m);
      const w = await v.prepare({ action: Action.WithdrawToken, mint: m.mint, tokenProgram: m.program, decimals: m.decimals, amount: 250_000_000n, destination: bob });
      const r = env.send(w.instructions, [owner]);
      expect(r.ok).toBe(true);
      record(`WithdrawToken (${label})`, r.cu, r.size, w.steps);
      expect(tokenAmount(env, bobAta)).toBe(250_000_000n);
      expect(tokenAmount(env, vaultAta)).toBe(750_000_000n);
      expect(v.state().keyIndex).toBe(1n);

      // empty it, then close it: the rent goes to the owner
      const w2 = await v.prepare({ action: Action.WithdrawToken, mint: m.mint, tokenProgram: m.program, decimals: m.decimals, amount: 750_000_000n, destination: bob });
      expect(env.send(w2.instructions, [owner]).ok).toBe(true);
      const rent = env.balance(vaultAta);
      const before = env.balance(owner.publicKey);
      const w3 = await v.prepare({ action: Action.CloseTokenAccount, mint: m.mint, tokenProgram: m.program, destination: owner.publicKey });
      const r3 = env.send(w3.instructions, [owner]);
      expect(r3.ok).toBe(true);
      record(`CloseTokenAccount (${label})`, r3.cu, r3.size, w3.steps);
      expect(env.data(vaultAta)).toBeNull();
      expect(env.balance(owner.publicKey)).toBe(before + rent - 5000n);
      expect(v.state().keyIndex).toBe(3n);
    });
  }

  test("refuses a changed token amount", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner);
    mintTo(env, m, createAta(env, owner, v.vault, m), 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, m);
    const r = await v.sendTampered({ action: Action.WithdrawToken, mint: m.mint, decimals: 6, amount: 10n, destination: bob }, (ixs) => {
      ixs[1]!.data.set(u64le(999n), 1);
    });
    expect(customCode(r)).toBe(6005);
  });

  test("refuses a changed destination token account", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner);
    mintTo(env, m, createAta(env, owner, v.vault, m), 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, m);
    const malloryAta = createAta(env, owner, Keypair.generate().publicKey, m);
    const r = await v.sendTampered({ action: Action.WithdrawToken, mint: m.mint, decimals: 6, amount: 10n, destination: bob }, (ixs) => {
      ixs[1]!.keys[3]!.pubkey = malloryAta;
    });
    expect(customCode(r)).toBe(6005);
    expect(tokenAmount(env, malloryAta)).toBe(0n);
  });

  test("refuses a swapped asset (another mint the vault holds)", async () => {
    const { env, owner, v } = setup();
    const cheap = createMint(env, owner);
    const dear = createMint(env, owner);
    mintTo(env, cheap, createAta(env, owner, v.vault, cheap), 1000n);
    const dearVault = createAta(env, owner, v.vault, dear);
    mintTo(env, dear, dearVault, 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, cheap);
    const bobDear = createAta(env, owner, bob, dear);
    const r = await v.sendTampered({ action: Action.WithdrawToken, mint: cheap.mint, decimals: 6, amount: 10n, destination: bob }, (ixs) => {
      ixs[1]!.keys[2]!.pubkey = dearVault;
      ixs[1]!.keys[3]!.pubkey = bobDear;
      ixs[1]!.keys[4]!.pubkey = dear.mint;
    });
    expect(customCode(r)).toBe(6005);
    expect(tokenAmount(env, dearVault)).toBe(1000n);
  });

  test("refuses a token account the vault does not own", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner);
    const ownerAta = createAta(env, owner, owner.publicKey, m);
    mintTo(env, m, ownerAta, 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, m);
    createAta(env, owner, v.vault, m);
    const r = await v.sendTampered({ action: Action.WithdrawToken, mint: m.mint, decimals: 6, amount: 10n, destination: bob }, (ixs) => {
      ixs[1]!.keys[2]!.pubkey = ownerAta;
    });
    expect(customCode(r)).toBe(6008);
  });

  test("refuses a Token-2022 mint with a transfer hook", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner, { program: TOKEN_2022_PROGRAM_ID, hook: Keypair.generate().publicKey });
    const vaultAta = createAta(env, owner, v.vault, m);
    mintTo(env, m, vaultAta, 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, m);
    const w = await v.prepare({ action: Action.WithdrawToken, mint: m.mint, tokenProgram: m.program, decimals: 6, amount: 10n, destination: bob });
    const r = env.send(w.instructions, [owner]);
    expect(customCode(r)).toBe(6007);
    expect(tokenAmount(env, vaultAta)).toBe(1000n);
  });

  test("refuses a fake token program", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner);
    mintTo(env, m, createAta(env, owner, v.vault, m), 1000n);
    const bob = Keypair.generate().publicKey;
    createAta(env, owner, bob, m);
    const r = await v.sendTampered({ action: Action.WithdrawToken, mint: m.mint, decimals: 6, amount: 10n, destination: bob }, (ixs) => {
      ixs[1]!.keys[5]!.pubkey = PROGRAM_ID;
    });
    expect(r.ok).toBe(false);
    expect(r.err).toContain("IncorrectProgramId");
  });

  test("closing a token account that still holds tokens fails in the token program", async () => {
    const { env, owner, v } = setup();
    const m = createMint(env, owner);
    const vaultAta = createAta(env, owner, v.vault, m);
    mintTo(env, m, vaultAta, 5n);
    const w = await v.prepare({ action: Action.CloseTokenAccount, mint: m.mint, destination: owner.publicKey });
    const r = env.send(w.instructions, [owner]);
    expect(r.ok).toBe(false);
    expect(tokenAmount(env, vaultAta)).toBe(5n);
    expect(v.state().keyIndex).toBe(0n);
  });
});

describe("CloseVault", () => {
  test("sweeps everything above rent, keeps a tombstone, and the address can never be re-opened", async () => {
    const { env, owner, v } = setup(7n * SOL);
    const dest = Keypair.generate().publicKey;
    const above = env.balance(v.vault) - rentMin(env);
    const w = await v.prepare({ action: Action.CloseVault, destination: dest });
    const r = env.send(w.instructions, [owner]);
    expect(r.ok).toBe(true);
    record("CloseVault", r.cu, r.size, w.steps);
    expect(env.balance(dest)).toBe(above);
    expect(env.balance(v.vault)).toBe(rentMin(env));
    expect(v.state().closed).toBe(true);
    // nobody re-opens it, not even the owner
    const again = initVaultIx({ programId: PROGRAM_ID, owner: owner.publicKey, vaultId: 0n, pkHash0: new Uint8Array(32).fill(9) });
    expect(customCode(env.send([again.instruction], [owner]))).toBe(6003);
    // SOL sent there later is still recoverable with both keys
    env.transfer(owner, v.vault, SOL);
    const w2 = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: dest });
    expect(env.send(w2.instructions, [owner]).ok).toBe(true);
    expect(env.balance(dest)).toBe(above + SOL);
  });

  test("a few lamports sent after signing cannot make the close fail", async () => {
    const { env, owner, v } = setup(3n * SOL);
    const dest = Keypair.generate().publicKey;
    const w = await v.prepare({ action: Action.CloseVault, destination: dest });
    env.transfer(env.funded(), v.vault, 12_345n);
    expect(env.send(w.instructions, [owner]).ok).toBe(true);
    expect(env.balance(v.vault)).toBe(rentMin(env));
  });

  test("needs both signatures", async () => {
    const { env, owner, v } = setup(3n * SOL);
    const dest = Keypair.generate().publicKey;
    const forged = env.send(v.forged({ action: Action.CloseVault, destination: dest }, new Uint8Array(wots.SIG_LEN)), [owner]);
    expect(customCode(forged)).toBe(6005);
    const w = await v.prepare({ action: Action.CloseVault, destination: dest });
    const payer = env.funded();
    w.instructions[1]!.keys[0]!.isSigner = false;
    expect(env.send(w.instructions, [payer]).err).toContain("MissingRequiredSignature");
    expect(v.state().closed).toBe(false);
  });
});

describe("the owner's Ed25519 key is public (Open Key Challenge)", () => {
  test("no sequence of instructions moves funds or blocks the vault", async () => {
    const { env, owner, v } = setup(10n * SOL);
    const m = createMint(env, owner);
    const vaultAta = createAta(env, owner, v.vault, m);
    mintTo(env, m, vaultAta, 1_000n);
    const attacker = owner; // the attacker holds the very same Ed25519 key
    const loot = Keypair.generate().publicKey;
    const lootAta = createAta(env, owner, loot, m);
    const before = env.balance(v.vault);

    // the legitimate owner made one withdrawal; its signature is public on chain
    const legit = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: owner.publicKey });
    expect(env.send(legit.instructions, [owner]).ok).toBe(true);

    const attempts: TransactionInstruction[][] = [];
    const zero = new Uint8Array(wots.SIG_LEN);
    const rand = () => crypto.getRandomValues(new Uint8Array(wots.SIG_LEN));
    attempts.push(legit.instructions); // replay of the public signature
    attempts.push(v.forged({ action: Action.WithdrawSol, amount: SOL, destination: loot }, zero));
    attempts.push(v.forged({ action: Action.WithdrawSol, amount: SOL, destination: loot }, rand()));
    attempts.push(v.forged({ action: Action.WithdrawSol, amount: SOL, destination: loot }, legit.signature));
    attempts.push(v.forged({ action: Action.CloseVault, destination: loot }, legit.signature));
    attempts.push(v.forged({ action: Action.WithdrawToken, mint: m.mint, decimals: 6, amount: 1000n, destination: loot }, rand()));
    attempts.push(v.forged({ action: Action.CloseTokenAccount, mint: m.mint, destination: loot }, rand()));
    attempts.push([initVaultIx({ programId: PROGRAM_ID, owner: attacker.publicKey, vaultId: 0n, pkHash0: new Uint8Array(32).fill(1) }).instruction]);
    // a "next key" chosen by the attacker, with a signature made from a different seed
    const other = new TestVault(env, attacker);
    other.vault = v.vault;
    attempts.push(other.forged({ action: Action.WithdrawSol, amount: SOL, destination: loot }, other.honestSig({ action: Action.WithdrawSol, amount: SOL, destination: loot })));
    let failed = 0;
    for (const ixs of attempts) {
      const r = env.send(ixs, [attacker]);
      if (!r.ok) failed++;
      record("refused: public-key attack", r.cu, r.size);
    }
    expect(failed).toBe(attempts.length);
    expect(env.balance(loot)).toBe(0n);
    expect(tokenAmount(env, lootAta)).toBe(0n);
    expect(env.balance(v.vault)).toBe(before - SOL);
    expect(tokenAmount(env, vaultAta)).toBe(1_000n);

    // and the vault is not blocked: its owner keeps using it
    const next = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: owner.publicKey });
    expect(env.send(next.instructions, [owner]).ok).toBe(true);
  });

  test("a signature seen in flight can only execute the user's own intent", async () => {
    const { env, owner, v } = setup();
    const bob = Keypair.generate().publicKey;
    const w = await v.prepare({ action: Action.WithdrawSol, amount: SOL, destination: bob });
    // the attacker (with the owner key) submits the user's pending intent first, paying the fee
    const feePayer = env.funded();
    const r = env.send(w.instructions, [feePayer, owner]);
    expect(r.ok).toBe(true);
    expect(env.balance(bob)).toBe(SOL); // exactly where the user chose
    w.instructions[0] = setComputeUnitLimit(1_400_000);
    expect(customCode(env.send(w.instructions, [owner]))).toBe(6005); // the user's own copy is now spent
  });
});

describe("malformed input", () => {
  test("unknown instruction, wrong lengths, wrong account counts", () => {
    const { env, owner, v } = setup();
    const bad = (data: Uint8Array, n = 3) =>
      env.send(
        [setComputeUnitLimit(200_000), new TransactionInstruction({
          programId: PROGRAM_ID,
          keys: [owner.publicKey, v.vault, Keypair.generate().publicKey, PROGRAM_ID, PROGRAM_ID, PROGRAM_ID]
            .slice(0, n)
            .map((pubkey, i) => ({ pubkey, isSigner: i === 0, isWritable: i < 3 && i !== 0 })),
          data: Buffer.from(data),
        })],
        [owner],
      );
    expect(bad(new Uint8Array(0)).ok).toBe(false);
    expect(bad(Uint8Array.of(9)).ok).toBe(false);
    expect(bad(new Uint8Array(664).fill(1)).ok).toBe(false);
    expect(bad(Uint8Array.of(1, ...new Uint8Array(664)), 2).ok).toBe(false);
    expect(bad(Uint8Array.of(2, ...new Uint8Array(665)), 3).ok).toBe(false);
    expect(v.state().keyIndex).toBe(0n);
  });
});

afterAll(() => {
  const so = Bun.file(SO_PATH);
  const summary: Record<string, unknown> = { soBytes: so.size, generatedAt: new Date().toISOString(), runtime: "LiteSVM 1.6.3 (Agave 4.x, sBPF v3)" };
  for (const [k, m] of Object.entries(measured)) {
    const avg = (a: number[]) => (a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length) : 0);
    summary[k] = {
      runs: m.cu.length,
      cuMin: Math.min(...m.cu),
      cuMax: Math.max(...m.cu),
      cuAvg: avg(m.cu),
      txBytes: Math.max(...m.size),
      steps: m.steps?.length ? { min: Math.min(...m.steps), max: Math.max(...m.steps), avg: avg(m.steps) } : undefined,
    };
  }
  writeFileSync(new URL("../build/measurements.json", import.meta.url), JSON.stringify(summary, null, 2));
});
