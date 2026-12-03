/**
 * The post-quantum seed: 32 random bytes, backed up as 24 BIP-39 words (its entropy), kept
 * encrypted with a password (scrypt → AES-256-GCM through WebCrypto). It is a different secret
 * from any wallet's Ed25519 recovery phrase.
 */
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { fromBase64, toBase64 } from "./bytes";

export const SEED_LEN = 32;

export function generateSeed(): Uint8Array {
  const s = new Uint8Array(SEED_LEN);
  crypto.getRandomValues(s);
  return s;
}

export function seedToWords(seed: Uint8Array): string[] {
  if (seed.length !== SEED_LEN) throw new Error("seed must be 32 bytes");
  return entropyToMnemonic(seed, wordlist).split(" ");
}

export function wordsToSeed(words: string | string[]): Uint8Array {
  const phrase = (Array.isArray(words) ? words.join(" ") : words).trim().toLowerCase().split(/\s+/).join(" ");
  if (phrase.split(" ").length !== 24) throw new Error("the backup is 24 words");
  if (!validateMnemonic(phrase, wordlist)) throw new Error("those 24 words are not a valid backup (checksum)");
  return mnemonicToEntropy(phrase, wordlist);
}

export function isWord(w: string): boolean {
  return wordlist.includes(w.trim().toLowerCase());
}

export const WORDLIST = wordlist;

/** Three distinct word positions (0-based) for the backup quiz. */
export function quizPositions(): number[] {
  const picks = new Set<number>();
  const r = new Uint32Array(8);
  while (picks.size < 3) {
    crypto.getRandomValues(r);
    for (const x of r) if (picks.size < 3) picks.add(x % 24);
  }
  return [...picks].sort((a, b) => a - b);
}

export interface EncryptedSeed {
  v: 1;
  kdf: "scrypt";
  n: number;
  r: number;
  p: number;
  salt: string;
  iv: string;
  ct: string;
}

const SCRYPT = { N: 2 ** 15, r: 8, p: 1 };

async function deriveKey(password: string, salt: Uint8Array, n: number, r: number, p: number) {
  const raw = await scryptAsync(new TextEncoder().encode(password.normalize("NFKC")), salt, { N: n, r, p, dkLen: 32 });
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSeed(seed: Uint8Array, password: string): Promise<EncryptedSeed> {
  if (password.length < 8) throw new Error("use a password of at least 8 characters");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, seed as BufferSource));
  return { v: 1, kdf: "scrypt", n: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: toBase64(salt), iv: toBase64(iv), ct: toBase64(ct) };
}

export async function decryptSeed(e: EncryptedSeed, password: string): Promise<Uint8Array> {
  const key = await deriveKey(password, fromBase64(e.salt), e.n, e.r, e.p);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(e.iv) as BufferSource }, key, fromBase64(e.ct) as BufferSource);
    return new Uint8Array(pt);
  } catch {
    throw new Error("wrong password");
  }
}

/** Encrypt any small secret (the optional Ed25519 hot key) the same way. */
export const encryptSecret = encryptSeed;
export const decryptSecret = decryptSeed;
