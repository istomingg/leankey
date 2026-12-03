/** Shapes shared by the background, the extension pages and the page wallet. */
import type { EncryptedSeed, Network, JournalEntry } from "@twokey/core";

export type OwnerMode = "external" | "builtin";

export interface Keystore {
  v: 1;
  /** The post-quantum seed (32 bytes), encrypted with the password. */
  pq: EncryptedSeed;
  /** The optional hot Ed25519 account's 32-byte seed, encrypted the same way. */
  hot?: EncryptedSeed;
  hotAddress?: string;
  createdAt: number;
  backupVerified: boolean;
}

export interface VaultRecord {
  network: Network;
  address: string;
  owner: string;
  vaultId: string;
  mode: OwnerMode;
  addedAt: number;
}

export interface Settings {
  network: Network;
  rpc: Partial<Record<Network, string>>;
  autoLockMinutes: number;
  currency: "USD" | "none";
}

export const DEFAULT_SETTINGS: Settings = { network: "mainnet", rpc: {}, autoLockMinutes: 15, currency: "USD" };

export interface SiteGrant {
  origin: string;
  connectedAt: number;
  accounts: string[];
}

export interface State {
  initialized: boolean;
  unlocked: boolean;
  hotAddress: string | null;
  backupVerified: boolean;
  settings: Settings;
  vaults: VaultRecord[];
  programId: string;
}

/** A request a web page made, waiting for the user in the approval window. */
export type DappRequest =
  | { kind: "connect"; origin: string }
  | { kind: "signTransaction"; origin: string; transactions: string[]; send: boolean; chain?: string }
  | { kind: "signMessage"; origin: string; message: string }
  | { kind: "openVault"; origin: string; network: Network; owner: string; vaultId: string }
  | {
      kind: "signIntent";
      origin: string;
      network: Network;
      vault: string;
      owner: string;
      keyIndex: string;
      action: number;
      mint?: string | null;
      tokenProgram?: string;
      decimals?: number;
      amount: string;
      destination: string;
      destinationTokenAccount?: string;
      vaultTokenAccount?: string;
    };

export interface PendingApproval {
  id: string;
  request: DappRequest;
  createdAt: number;
}

export type { JournalEntry };
