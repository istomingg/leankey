/**
 * Runs build/twokey.so in LiteSVM (Agave's runtime, sBPF v3) with web3.js-built transactions.
 */
import { address, getTransactionDecoder } from "@solana/kit";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";
import { PROGRAM_ID as IDS } from "@twokey/core";

export const PROGRAM_ID = new PublicKey(IDS.localnet);
export const SO_PATH = new URL("../build/twokey.so", import.meta.url).pathname;

export interface SendResult {
  ok: boolean;
  cu: number;
  logs: string[];
  err: string;
  size: number;
}

const decoder = getTransactionDecoder();

export class Env {
  svm: LiteSVM;
  constructor() {
    this.svm = new LiteSVM();
    this.svm.addProgramFromFile(address(PROGRAM_ID.toBase58()), SO_PATH);
  }

  funded(lamports = 100_000_000_000n): Keypair {
    const k = Keypair.generate();
    this.airdrop(k.publicKey, lamports);
    return k;
  }

  airdrop(pk: PublicKey, lamports: bigint) {
    const r = this.svm.airdrop(address(pk.toBase58()), lamports as never);
    if (!r || r instanceof FailedTransactionMetadata) throw new Error("airdrop failed");
  }

  balance(pk: PublicKey): bigint {
    return (this.svm.getBalance(address(pk.toBase58())) as bigint | null) ?? 0n;
  }

  data(pk: PublicKey): Uint8Array | null {
    const a = this.svm.getAccount(address(pk.toBase58()));
    return a.exists ? new Uint8Array(a.data) : null;
  }

  owner(pk: PublicKey): string | null {
    const a = this.svm.getAccount(address(pk.toBase58()));
    return a.exists ? a.programAddress : null;
  }

  /** Sign with `signers` (the first pays) and send. Never throws on a failed transaction. */
  send(ixs: TransactionInstruction[], signers: Keypair[]): SendResult {
    const tx = new Transaction();
    tx.add(...ixs);
    tx.feePayer = signers[0]!.publicKey;
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.sign(...signers);
    const bytes = tx.serialize({ requireAllSignatures: true, verifySignatures: false });
    const r = this.svm.sendTransaction(decoder.decode(bytes) as never);
    this.svm.expireBlockhash();
    if (r instanceof FailedTransactionMetadata) {
      const m = r.meta();
      return { ok: false, cu: Number(m.computeUnitsConsumed()), logs: m.logs(), err: String(r.toString()), size: bytes.length };
    }
    return { ok: true, cu: Number(r.computeUnitsConsumed()), logs: r.logs(), err: "", size: bytes.length };
  }

  /** The serialized size a transaction would have, without sending it. */
  sizeOf(ixs: TransactionInstruction[], signers: Keypair[]): number {
    const tx = new Transaction();
    tx.add(...ixs);
    tx.feePayer = signers[0]!.publicKey;
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.sign(...signers);
    return tx.serialize({ requireAllSignatures: true, verifySignatures: false }).length;
  }

  transfer(from: Keypair, to: PublicKey, lamports: bigint) {
    return this.send([SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports })], [from]);
  }
}

/** The custom error code of a failed result, if any (`Custom(6005)` → 6005). */
export function customCode(r: SendResult): number | null {
  const m = /Custom\((\d+)\)/.exec(r.err) ?? /custom program error: 0x([0-9a-f]+)/i.exec(r.logs.join("\n"));
  if (!m) return null;
  return m[0].includes("0x") ? parseInt(m[1]!, 16) : Number(m[1]);
}
