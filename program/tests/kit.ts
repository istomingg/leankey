/** Test helpers: a vault under test, token mints, and the measurements file. */
import {
  ExtensionType,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createInitializeTransferHookInstruction,
  createMintToInstruction,
  getMintLen,
} from "@solana/spl-token";
import { Keypair, PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import {
  Action,
  CU_MAX,
  setComputeUnitLimit,
  MemoryJournal,
  TOKEN_PROGRAM_ID,
  associatedTokenAddress,
  buildIntent,
  decodeVault,
  encodeIntent,
  generateSeed,
  instructionsFor,
  keyContext,
  openVault,
  signWithdrawal,
  wots,
  type WithdrawalRequest,
} from "@twokey/core";
import { Env, PROGRAM_ID, type SendResult } from "./harness";

export class TestVault {
  seed = generateSeed();
  journal = new MemoryJournal();
  vault!: PublicKey;
  constructor(public env: Env, public owner: Keypair, public vaultId = 0n) {}

  open(): SendResult {
    const o = openVault(this.seed, PROGRAM_ID, this.owner.publicKey, this.vaultId);
    this.vault = o.vault;
    return this.env.send([o.instruction], [this.owner]);
  }

  state() {
    return decodeVault(this.env.data(this.vault)!);
  }

  request(p: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, "action" | "destination">): WithdrawalRequest {
    return {
      seed: this.seed,
      programId: PROGRAM_ID,
      owner: this.owner.publicKey,
      vault: this.vault,
      keyIndex: this.state().keyIndex,
      amount: 0n,
      ...p,
    };
  }

  async prepare(p: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, "action" | "destination">) {
    return signWithdrawal(this.request(p), this.journal);
  }

  /** Sign honestly, then let `tamper` change the instruction data before sending. */
  async sendTampered(
    p: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, "action" | "destination">,
    tamper: (ixs: TransactionInstruction[]) => void,
    signers: Keypair[] = [this.owner],
  ) {
    const w = await this.prepare(p);
    w.instructions[0] = setComputeUnitLimit(CU_MAX); // a changed intent may need more hash steps
    tamper(w.instructions);
    return this.env.send(w.instructions, signers);
  }

  /** Instructions for a request with a chosen signature (no journal), e.g. a forged one. */
  forged(p: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, "action" | "destination">, sig: Uint8Array) {
    const r = this.request(p);
    const { intent, extra } = buildIntent(r);
    const ixs = instructionsFor(r, intent, sig, extra).instructions;
    ixs[0] = setComputeUnitLimit(CU_MAX);
    return ixs;
  }

  /** The honest signature for a request, without touching the journal. */
  honestSig(p: Partial<WithdrawalRequest> & Pick<WithdrawalRequest, "action" | "destination">) {
    const r = this.request(p);
    const { intent } = buildIntent(r);
    return wots.sign(this.seed, keyContext(PROGRAM_ID, this.vault, r.keyIndex), encodeIntent(intent));
  }
}

export interface Mint {
  mint: PublicKey;
  program: PublicKey;
  decimals: number;
  authority: Keypair;
}

export function createMint(env: Env, payer: Keypair, opts: { program?: PublicKey; decimals?: number; hook?: PublicKey } = {}): Mint {
  const program = opts.program ?? TOKEN_PROGRAM_ID;
  const decimals = opts.decimals ?? 6;
  const mintKp = Keypair.generate();
  const exts = opts.hook ? [ExtensionType.TransferHook] : [];
  const space = getMintLen(exts);
  const lamports = env.svm.minimumBalanceForRentExemption(BigInt(space));
  const ixs: TransactionInstruction[] = [
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mintKp.publicKey, space, lamports: Number(lamports), programId: program }),
  ];
  if (opts.hook) ixs.push(createInitializeTransferHookInstruction(mintKp.publicKey, payer.publicKey, opts.hook, program));
  ixs.push(createInitializeMint2Instruction(mintKp.publicKey, decimals, payer.publicKey, null, program));
  const r = env.send(ixs, [payer, mintKp]);
  if (!r.ok) throw new Error("mint: " + r.err + "\n" + r.logs.join("\n"));
  return { mint: mintKp.publicKey, program, decimals, authority: payer };
}

export function ata(owner: PublicKey, m: Mint) {
  return associatedTokenAddress(owner, m.mint, m.program);
}

export function createAta(env: Env, payer: Keypair, owner: PublicKey, m: Mint): PublicKey {
  const a = ata(owner, m);
  const r = env.send([createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, a, owner, m.mint, m.program)], [payer]);
  if (!r.ok) throw new Error("ata: " + r.err + "\n" + r.logs.join("\n"));
  return a;
}

export function mintTo(env: Env, m: Mint, dest: PublicKey, amount: bigint) {
  const r = env.send([createMintToInstruction(m.mint, dest, m.authority.publicKey, amount, [], m.program)], [m.authority]);
  if (!r.ok) throw new Error("mintTo: " + r.err + "\n" + r.logs.join("\n"));
}

export function tokenAmount(env: Env, account: PublicKey): bigint {
  const d = env.data(account);
  if (!d) return -1n;
  return new DataView(d.buffer, d.byteOffset).getBigUint64(64, true);
}

export { Action };
