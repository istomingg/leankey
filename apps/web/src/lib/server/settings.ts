import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_MAINNET_LIMIT_SOL } from "@twokey/core";
import { DATA_DIR } from "./config";

/** What /admin edits. Stored in data/settings.json (git-ignored), written atomically. */
export interface Settings {
  xUrl: string;
  telegramUrl: string;
  /** Contract address of the token, kept exactly as entered; empty shows "CA: SOON". */
  ca: string;
  challengeVault: string;
  bannerText: string;
  mainnetLimitSol: number;
  storeChrome: string;
  storeEdge: string;
  storeFirefox: string;
  securityContact: string;
  githubUrl: string;
}

export const DEFAULT_SETTINGS: Settings = {
  xUrl: "",
  telegramUrl: "",
  ca: "",
  challengeVault: "",
  bannerText: "",
  mainnetLimitSol: DEFAULT_MAINNET_LIMIT_SOL,
  storeChrome: "",
  storeEdge: "",
  storeFirefox: "",
  securityContact: "",
  githubUrl: "",
};

const FILE = join(DATA_DIR, "settings.json");

export function getSettings(): Settings {
  if (!existsSync(FILE)) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(readFileSync(FILE, "utf8")) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const URL_FIELDS = ["xUrl", "telegramUrl", "storeChrome", "storeEdge", "storeFirefox", "githubUrl"] as const;

export function validate(input: Record<string, unknown>): Settings {
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = input[k];
    if (v === undefined) continue;
    if (k === "mainnetLimitSol") {
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0 || n > 1_000_000) throw new Error("The mainnet limit must be a positive number of SOL.");
      s.mainnetLimitSol = n;
    } else {
      (s as unknown as Record<string, string>)[k] = String(v).trim().slice(0, 500);
    }
  }
  for (const k of URL_FIELDS) {
    if (s[k] && !/^https:\/\/[^\s]+$/.test(s[k])) throw new Error(`${k} must be an https:// URL.`);
  }
  return s;
}

export function saveSettings(s: Settings) {
  mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, FILE);
}
