/**
 * Wallet Standard plumbing: find wallets, connect, sign. The Lean Key extension is a Wallet Standard
 * wallet too; besides the usual solana: features it has twokey:* features for the post-quantum half
 * of a vault.
 */
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import type { Network } from "@twokey/core";

type Features = Record<string, any>;
export type SolanaWallet = Omit<Wallet, "features"> & { readonly features: Features };

const CONNECT = "standard:connect";
const DISCONNECT = "standard:disconnect";
const EVENTS = "standard:events";
const SIGN_TX = "solana:signTransaction";

export const chainFor = (network: Network) => `solana:${network}` as const;

function isUsable(w: Wallet): boolean {
  const f = w.features as Features;
  return CONNECT in f && SIGN_TX in f && w.chains.some((c) => c.startsWith("solana:"));
}

export function listWallets(): SolanaWallet[] {
  return getWallets().get().filter(isUsable) as unknown as SolanaWallet[];
}

export function findTwokey(): SolanaWallet | null {
  return (getWallets().get().find((w) => w.name === "Lean Key" && "twokey:signIntent" in w.features) as unknown as SolanaWallet | undefined) ?? null;
}

export function onWalletsChanged(listener: () => void): () => void {
  const api = getWallets();
  const a = api.on("register", listener);
  const b = api.on("unregister", listener);
  return () => {
    a();
    b();
  };
}

export async function connectWallet(wallet: SolanaWallet, silent = false): Promise<WalletAccount | null> {
  const existing = wallet.accounts.find((a) => a.chains.some((c) => c.startsWith("solana:")));
  if (existing && silent) return existing;
  const { accounts } = await wallet.features[CONNECT].connect(silent ? { silent: true } : undefined);
  const account = (accounts as WalletAccount[]).find((a) => a.chains.some((c) => c.startsWith("solana:"))) ?? accounts[0];
  if (!account && !silent) throw new Error("The wallet returned no Solana account.");
  return account ?? null;
}

export async function disconnectWallet(wallet: SolanaWallet) {
  await wallet.features[DISCONNECT]?.disconnect().catch(() => undefined);
}

export function onAccountChange(wallet: SolanaWallet, listener: (accounts: readonly WalletAccount[]) => void): () => void {
  const events = wallet.features[EVENTS];
  if (!events) return () => undefined;
  return events.on("change", (p: { accounts?: readonly WalletAccount[] }) => {
    if (p.accounts) listener(p.accounts);
  });
}

/** Ask the wallet to sign serialized transactions; returns the signed bytes in order. */
export async function signTransactions(wallet: SolanaWallet, account: WalletAccount, network: Network, txs: Uint8Array[]): Promise<Uint8Array[]> {
  const out = await wallet.features[SIGN_TX].signTransaction(...txs.map((transaction) => ({ account, transaction, chain: chainFor(network) })));
  return (out as { signedTransaction: Uint8Array }[]).map((o) => new Uint8Array(o.signedTransaction));
}

/* ------------------------------------------------------------------ Lean Key features */

export interface SerializedIx {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}

export interface SignedIntent {
  keyIndex: string;
  intent: string;
  signature: string;
  nextPkHash: string;
  instructions: SerializedIx[];
  simulatedUnits: number;
}

export interface PendingIntent {
  keyIndex: string;
  createdAt: number;
  action: number;
  amount: string;
  asset: string | null;
  destination: string;
}

export const twokey = {
  openVault: (w: SolanaWallet, p: { network: Network; owner: string; vaultId: string }) =>
    w.features["twokey:openVault"].openVault(p) as Promise<{ vault: string; pkHash0: string; bump: number; instruction: SerializedIx }>,
  signIntent: (w: SolanaWallet, p: Record<string, unknown>) => w.features["twokey:signIntent"].signIntent(p) as Promise<SignedIntent>,
  pendingIntent: (w: SolanaWallet, p: { vault: string; keyIndex: string }) => w.features["twokey:pendingIntent"].pendingIntent(p) as Promise<PendingIntent | null>,
  getVaults: (w: SolanaWallet, network: Network) => w.features["twokey:getVaults"].getVaults(network) as Promise<{ address: string; owner: string; vaultId: string; mode: string }[]>,
  checkVaults: (w: SolanaWallet, p: { network: Network; vaults: string[] }) =>
    w.features["twokey:checkVaults"]?.checkVaults(p) as Promise<Record<string, boolean | null>> | undefined,
  status: (w: SolanaWallet) => w.features["twokey:status"].status() as Promise<{ initialized: boolean; unlocked: boolean; network: string; connected: boolean }>,
};

const LAST = "twokey:last-wallet";
export function rememberWallet(name: string | null) {
  try {
    if (name) localStorage.setItem(LAST, name);
    else localStorage.removeItem(LAST);
  } catch {}
}
export function lastWallet(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}
