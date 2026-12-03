/**
 * A stand-in for any Solana dApp, used by the extension e2e. It finds wallets only through the
 * Wallet Standard (@wallet-standard/app), and for the external-owner mode it plays the user's own
 * wallet (Phantom, a Ledger…) with a Keypair it holds: the extension never sees that key.
 */
import { Buffer } from "buffer";
import { getWallets } from "@wallet-standard/app";
import type { Wallet } from "@wallet-standard/core";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { PROGRAM_ID, getVault, openVault as openWithSeed } from "@twokey/core";

const RPC = "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const programId = new PublicKey(PROGRAM_ID.localnet);
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function twokey(): Wallet {
  const w = getWallets().get().find((x) => x.name === "Lean Key");
  if (!w) throw new Error("Lean Key is not registered");
  return w;
}
const feature = <T>(name: string) => (twokey().features as Record<string, T>)[name]!;

interface SerializedIx { programId: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string }
const toIx = (s: SerializedIx) =>
  new TransactionInstruction({ programId: new PublicKey(s.programId), keys: s.keys.map((k) => ({ ...k, pubkey: new PublicKey(k.pubkey) })), data: Buffer.from(unb64(s.data)) });

async function sendAsOwner(owner: Keypair, ixs: TransactionInstruction[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: owner.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(owner);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const c = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (c.value.err) throw new Error(JSON.stringify(c.value.err));
  return sig;
}

let owner: Keypair | null = null;

const dapp = {
  wallets: () => getWallets().get().map((w) => ({ name: w.name, features: Object.keys(w.features), chains: w.chains })),
  async connect() {
    const r = await feature<{ connect: () => Promise<{ accounts: { address: string }[] }> }>("standard:connect").connect();
    return r.accounts.map((a) => a.address);
  },
  async disconnect() {
    await feature<{ disconnect: () => Promise<void> }>("standard:disconnect").disconnect();
  },
  async signMessage(text: string) {
    const account = twokey().accounts[0];
    const [r] = await feature<{ signMessage: (...i: { account: unknown; message: Uint8Array }[]) => Promise<{ signature: Uint8Array }[]> }>("solana:signMessage").signMessage({
      account, message: new TextEncoder().encode(text),
    });
    return { signature: b64(r!.signature), publicKey: account!.address };
  },
  async transfer(to: string, lamports: number) {
    const account = twokey().accounts[0]!;
    const from = new PublicKey(account.address);
    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: from, recentBlockhash: blockhash }).add(SystemProgram.transfer({ fromPubkey: from, toPubkey: new PublicKey(to), lamports }));
    const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
    const [r] = await feature<{ signAndSendTransaction: (...i: unknown[]) => Promise<{ signature: Uint8Array }[]> }>("solana:signAndSendTransaction").signAndSendTransaction({
      account, chain: "solana:localnet", transaction: new Uint8Array(bytes),
    });
    const sig = r!.signature;
    const { default: bs58 } = await import("bs58");
    const s = bs58.encode(sig);
    await conn.confirmTransaction(s, "confirmed");
    return s;
  },
  /** External owner: this page's own key is the Ed25519 owner. */
  newOwner() {
    owner = Keypair.generate();
    return owner.publicKey.toBase58();
  },
  async openVault(vaultId: string) {
    const r = await feature<{ openVault: (p: unknown) => Promise<{ vault: string; instruction: SerializedIx }> }>("twokey:openVault").openVault({
      network: "localnet", owner: owner!.publicKey.toBase58(), vaultId,
    });
    const sig = await sendAsOwner(owner!, [toIx(r.instruction)]);
    return { vault: r.vault, signature: sig };
  },
  async keyIndex(vault: string) {
    const v = await getVault(conn, programId, new PublicKey(vault));
    return v ? v.state.keyIndex.toString() : null;
  },
  async signIntent(vault: string, destination: string, amount: string, send: boolean) {
    const v = await getVault(conn, programId, new PublicKey(vault));
    const r = await feature<{ signIntent: (p: unknown) => Promise<{ keyIndex: string; signature: string; instructions: SerializedIx[]; simulatedUnits: number }> }>("twokey:signIntent").signIntent({
      network: "localnet", vault, owner: owner!.publicKey.toBase58(), keyIndex: v!.state.keyIndex.toString(), action: 1, amount, destination,
    });
    const tx = send ? await sendAsOwner(owner!, r.instructions.map(toIx)) : null;
    return { keyIndex: r.keyIndex, signature: r.signature, simulatedUnits: r.simulatedUnits, tx };
  },
  /** What a drainer with the owner key could do: open a vault of this owner with a seed of its own. */
  async openLookalike(vaultId: string) {
    const seed = crypto.getRandomValues(new Uint8Array(32));
    const o = openWithSeed(seed, programId, owner!.publicKey, BigInt(vaultId));
    await sendAsOwner(owner!, [o.instruction]);
    return o.vault.toBase58();
  },
  async checkVaults(vaults: string[]) {
    return feature<{ checkVaults: (p: unknown) => Promise<Record<string, boolean | null>> }>("twokey:checkVaults").checkVaults({ network: "localnet", vaults });
  },
  async pendingIntent(vault: string, keyIndex: string) {
    return feature<{ pendingIntent: (p: unknown) => Promise<unknown> }>("twokey:pendingIntent").pendingIntent({ vault, keyIndex });
  },
};

(window as unknown as { dapp: typeof dapp }).dapp = dapp;
