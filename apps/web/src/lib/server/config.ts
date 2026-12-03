import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_RPC, PROGRAM_ID, type Network } from "@twokey/core";

/** Where data files live: apps/web/data (cwd is apps/web under next dev/start). */
export const DATA_DIR = process.env.LEANKEY_DATA_DIR ?? join(process.cwd(), "data");

function network(): Network {
  const n = process.env.NETWORK ?? "mainnet";
  if (n === "localnet" || n === "devnet" || n === "mainnet") return n;
  throw new Error(`NETWORK must be localnet, devnet or mainnet, not ${n}`);
}

export const NETWORK = network();
export const RPC_URL = process.env.RPC_URL || DEFAULT_RPC[NETWORK];
export const WS_URL = process.env.WS_URL || RPC_URL.replace(/^http/, "ws").replace(":8899", ":8900");
export const PROGRAM = process.env.PROGRAM_ID || PROGRAM_ID[NETWORK];
export const SITE_URL = process.env.SITE_URL || "http://localhost:6100";

export interface ChallengeFile {
  network: Network;
  programId: string;
  vault: string;
  owner: string;
  ownerSecretBase58: string;
  ownerSecretJson: number[];
  createdAt?: string;
  fundedSol?: number;
}

/** The Open Key Challenge vault for this network, as scripts/challenge.ts wrote it. */
export function challengeFile(): ChallengeFile | null {
  const f = join(DATA_DIR, `challenge.${NETWORK}.json`);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, "utf8"));
}
