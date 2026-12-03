/** Terminal input and output for the CLI: arguments, passwords, keypairs, numbers. */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { homedir } from "node:os";
import { Keypair, PublicKey } from "@solana/web3.js";
import { decryptSeed, formatUnits, type EncryptedSeed, type IntentJournal, type JournalEntry } from "@twokey/core";

export class CliError extends Error {}

export interface Args {
  _: string[];
  flags: Record<string, string | true>;
}

const BOOLEAN = new Set(["json", "help", "version", "reset", "detach", "yes", "import", "show-words", "skip-preflight", "all", "send", "stop"]);

export function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-h") out.flags.help = true;
    else if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2) as [string, string | undefined];
      if (v !== undefined) out.flags[k] = v;
      else if (BOOLEAN.has(k) || i + 1 >= argv.length || argv[i + 1]!.startsWith("--")) out.flags[k] = true;
      else out.flags[k] = argv[++i]!;
    } else out._.push(a);
  }
  return out;
}

export function flag(a: Args, name: string): string | undefined {
  const v = a.flags[name];
  if (v === true) throw new CliError(`--${name} needs a value`);
  return v;
}

export function need(a: Args, name: string): string {
  const v = flag(a, name);
  if (!v) throw new CliError(`--${name} is required`);
  return v;
}

export function pos(a: Args, i: number, what: string): string {
  const v = a._[i];
  if (!v) throw new CliError(`missing ${what}`);
  return v;
}

export function pubkey(s: string, what = "address"): PublicKey {
  try {
    return new PublicKey(s);
  } catch {
    throw new CliError(`not a valid ${what}: ${s}`);
  }
}

export function expandHome(p: string) {
  return p.startsWith("~/") ? resolve(homedir(), p.slice(2)) : resolve(p);
}

/** A Solana CLI keypair file (a JSON array of 64 bytes). */
export function loadKeypair(path: string): Keypair {
  const p = expandHome(path);
  if (!existsSync(p)) throw new CliError(`no keypair file at ${p}`);
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
  } catch {
    throw new CliError(`${p} is not a Solana keypair file (a JSON array of 64 numbers)`);
  }
}

/** A keypair file path, or a bare public key (external owner: nothing to sign with here). */
export function keypairOrPubkey(s: string): { keypair?: Keypair; pubkey: PublicKey } {
  if (existsSync(expandHome(s))) {
    const keypair = loadKeypair(s);
    return { keypair, pubkey: keypair.publicKey };
  }
  return { pubkey: pubkey(s, "public key or keypair file") };
}

/** Read a line without echo (TTY), or LEANKEY_PASSWORD for scripts. */
export async function password(prompt: string): Promise<string> {
  const env = process.env.LEANKEY_PASSWORD;
  if (env) return env;
  if (!process.stdin.isTTY) throw new CliError("no TTY to ask for the password: set LEANKEY_PASSWORD");
  process.stderr.write(prompt);
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((res, rej) => {
    let s = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stderr.write("\n");
          return res(s);
        }
        if (c === "\u0003") {
          stdin.setRawMode(false);
          process.stderr.write("\n");
          return rej(new CliError("cancelled"));
        }
        if (c === "\u007f") s = s.slice(0, -1);
        else s += c;
      }
    };
    stdin.on("data", onData);
  });
}

export async function readLine(prompt: string): Promise<string> {
  process.stderr.write(prompt);
  for await (const line of console) return line.trim();
  return "";
}

export async function loadSeed(path: string): Promise<Uint8Array> {
  const p = expandHome(path);
  if (!existsSync(p)) throw new CliError(`no PQ seed file at ${p} (make one with: leankey keygen --out ${path})`);
  let enc: EncryptedSeed;
  try {
    enc = JSON.parse(readFileSync(p, "utf8"));
  } catch {
    throw new CliError(`${p} is not a Lean Key seed file`);
  }
  const pw = await password(`password for ${path}: `);
  try {
    return await decryptSeed(enc, pw);
  } catch {
    throw new CliError("wrong password");
  }
}

/** The journal of signed intents, a JSON file next to the seed: `<seed>.journal.json`. */
export class FileJournal implements IntentJournal {
  constructor(public path: string) {}
  private read(): Record<string, JournalEntry> {
    if (!existsSync(this.path)) return {};
    return JSON.parse(readFileSync(this.path, "utf8"));
  }
  async get(vault: string, keyIndex: bigint) {
    return this.read()[`${vault}:${keyIndex}`];
  }
  async put(e: JournalEntry) {
    const all = this.read();
    all[`${e.vault}:${e.keyIndex}`] = e;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
  }
  async all() {
    return Object.values(this.read());
  }
  async settle(vault: string, keyIndex: bigint, txSignature?: string) {
    const all = this.read();
    const k = `${vault}:${keyIndex}`;
    if (all[k]) {
      all[k] = { ...all[k]!, settled: true, txSignature: txSignature ?? all[k]!.txSignature };
      writeFileSync(this.path, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
    }
  }
}

export const journalFor = (seedPath: string) => new FileJournal(expandHome(seedPath) + ".journal.json");

export const int = (n: number | bigint) => BigInt(n).toLocaleString("en-US");
export const sol = (lamports: bigint) => formatUnits(lamports, 9).replace(/,/g, ",");

/** Parse a decimal amount into base units, exactly. */
export function parseAmount(s: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(s)) throw new CliError(`not an amount: ${s}`);
  const [w, f = ""] = s.split(".") as [string, string?];
  if (f.length > decimals) throw new CliError(`${s} has more than ${decimals} decimals`);
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

const color = process.stdout.isTTY && !process.env.NO_COLOR;
export const dim = (s: string) => (color ? `\x1b[2m${s}\x1b[0m` : s);
export const bold = (s: string) => (color ? `\x1b[1m${s}\x1b[0m` : s);
export const blue = (s: string) => (color ? `\x1b[34m${s}\x1b[0m` : s);
export const red = (s: string) => (color ? `\x1b[31m${s}\x1b[0m` : s);
