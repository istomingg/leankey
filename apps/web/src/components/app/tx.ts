/** Build a transaction for the connected wallet, let it sign, send it through the site's RPC proxy and wait. */
import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { confirmSignature, explainError } from "@twokey/core";
import type { WalletAccount } from "@wallet-standard/base";
import { signTransactions, type SerializedIx, type SolanaWallet } from "@/lib/wallets";

export type Network = "mainnet" | "devnet" | "localnet";

export const toIx = (s: SerializedIx) =>
  new TransactionInstruction({
    programId: new PublicKey(s.programId),
    keys: s.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(s.data, "base64"),
  });

export interface Sent {
  signature: string;
  slot: number;
  computeUnits: number | null;
  fee: number | null;
}

export async function signAndSend(
  conn: Connection,
  wallet: SolanaWallet,
  account: WalletAccount,
  network: Network,
  ixs: TransactionInstruction[],
  onStage?: (s: "signing" | "sending" | "confirming") => void,
): Promise<Sent> {
  const payer = new PublicKey(account.address);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(...ixs);
  onStage?.("signing");
  const [signed] = await signTransactions(wallet, account, network, [tx.serialize({ requireAllSignatures: false, verifySignatures: false })]);
  onStage?.("sending");
  let signature: string;
  try {
    signature = await conn.sendRawTransaction(signed!, { preflightCommitment: "confirmed", maxRetries: 5 });
  } catch (e) {
    const logs = (e as { logs?: string[] }).logs ?? [];
    throw new Error(explainError(e instanceof Error ? e.message : e, logs));
  }
  onStage?.("confirming");
  // poll once a second: the site's RPC is shared by every visitor
  const c = await confirmSignature(conn, signature, lastValidBlockHeight, 120_000, 1_000);
  const t = await conn.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
  if (c.err) throw new Error(explainError(c.err, t?.meta?.logMessages ?? []));
  return { signature, slot: c.slot, computeUnits: t?.meta?.computeUnitsConsumed ?? null, fee: t?.meta?.fee ?? null };
}
