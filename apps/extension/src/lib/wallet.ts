/**
 * Everything the background does with keys. Seeds live encrypted in storage.local; while unlocked,
 * the decrypted seeds live only in storage.session (memory, this browser session, extension pages
 * only) and are dropped by the auto-lock. Nothing here is reachable from a web page.
 */
import { browser } from "wxt/browser";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import {
  Action,
  DEFAULT_RPC,
  PROGRAM_ID,
  associatedTokenAddress,
  createAtaIdempotentIx,
  decryptSeed,
  encryptSeed,
  findVaults,
  fromBase64,
  generateSeed,
  getMint,
  getVault,
  openVault,
  seedMatchesVault,
  prepareSend,
  preflight,
  seedToWords,
  toBase64,
  transferCheckedIx,
  wordsToSeed,
  explainError,
  confirmSignature,
  type IntentJournal,
  type JournalEntry,
  type Network,
  type WithdrawalRequest,
  rpcConnection,
} from "@twokey/core";
import { DEFAULT_SETTINGS, type Keystore, type Settings, type SiteGrant, type State, type VaultRecord } from "./types";

/* ------------------------------------------------------------------ storage */

async function get<T>(key: string, fallback: T): Promise<T> {
  const r = await browser.storage.local.get(key);
  return (r[key] as T) ?? fallback;
}
const set = (key: string, value: unknown) => browser.storage.local.set({ [key]: value });

export const getSettings = () => get<Settings>("settings", DEFAULT_SETTINGS);
export async function setSettings(patch: Partial<Settings>) {
  const s = { ...(await getSettings()), ...patch };
  await set("settings", s);
  return s;
}
const getKeystore = () => get<Keystore | null>("keystore", null);
export const getVaults = () => get<VaultRecord[]>("vaults", []);
export const getSites = () => get<Record<string, SiteGrant>>("sites", {});

export async function rpcFor(network: Network) {
  const s = await getSettings();
  return s.rpc[network] || DEFAULT_RPC[network];
}
export async function connection(network: Network) {
  return rpcConnection(await rpcFor(network));
}
export function programIdFor(network: Network): PublicKey {
  const id = PROGRAM_ID[network];
  if (!id) throw new Error(`Lean Key is not deployed on ${network} yet.`);
  return new PublicKey(id);
}

/* ------------------------------------------------------------------ session (unlocked secrets) */

interface Unlocked {
  pq: string;
  hot?: string;
  until: number;
}

async function unlocked(): Promise<Unlocked | null> {
  const r = await browser.storage.session.get("unlocked");
  const u = r.unlocked as Unlocked | undefined;
  if (!u) return null;
  if (Date.now() > u.until) {
    await lock();
    return null;
  }
  return u;
}

async function touch() {
  const u = await unlocked();
  if (!u) return;
  const { autoLockMinutes } = await getSettings();
  u.until = Date.now() + autoLockMinutes * 60_000;
  await browser.storage.session.set({ unlocked: u });
}

export async function lock() {
  await browser.storage.session.remove("unlocked");
}

export async function checkAutoLock() {
  await unlocked();
}

async function secrets() {
  const u = await unlocked();
  if (!u) throw new Error("Lean Key is locked. Open the extension and unlock it.");
  await touch();
  return { pq: fromBase64(u.pq), hot: u.hot ? Keypair.fromSeed(fromBase64(u.hot)) : null };
}

export async function unlock(password: string) {
  const ks = await getKeystore();
  if (!ks) throw new Error("No wallet yet.");
  const pq = await decryptSeed(ks.pq, password);
  const hot = ks.hot ? await decryptSeed(ks.hot, password) : null;
  const { autoLockMinutes } = await getSettings();
  await browser.storage.session.set({
    unlocked: { pq: toBase64(pq), hot: hot ? toBase64(hot) : undefined, until: Date.now() + autoLockMinutes * 60_000 },
  });
}

/* ------------------------------------------------------------------ setup */

export async function state(): Promise<State> {
  const [ks, settings, vaults, u] = await Promise.all([getKeystore(), getSettings(), getVaults(), unlocked()]);
  return {
    initialized: !!ks,
    unlocked: !!u,
    hotAddress: ks?.hotAddress ?? null,
    backupVerified: ks?.backupVerified ?? false,
    settings,
    vaults: vaults.filter((v) => v.network === settings.network),
    programId: PROGRAM_ID[settings.network],
  };
}

/** A new PQ seed (24 words to back up), not saved until `create` gets the password. */
export function newSeedWords() {
  return seedToWords(generateSeed());
}

export async function create(p: { words: string[]; password: string; hot: "new" | "none" | "import"; hotSecret?: string }) {
  if (await getKeystore()) throw new Error("A wallet already exists. Reset it first.");
  const pq = wordsToSeed(p.words);
  let hotSeed: Uint8Array | null = null;
  if (p.hot === "new") hotSeed = crypto.getRandomValues(new Uint8Array(32));
  if (p.hot === "import") {
    const raw = (p.hotSecret ?? "").trim();
    let bytes: Uint8Array;
    if (raw.startsWith("[")) bytes = Uint8Array.from(JSON.parse(raw));
    else {
      const bs58 = (await import("bs58")).default;
      bytes = bs58.decode(raw);
    }
    if (bytes.length !== 64 && bytes.length !== 32) throw new Error("Paste a 64-byte secret key (base58 or a JSON array).");
    hotSeed = bytes.slice(0, 32);
    if (bytes.length === 64 && !Keypair.fromSeed(hotSeed).publicKey.equals(new PublicKey(bytes.slice(32))))
      throw new Error("That secret key does not match its public key.");
  }
  const ks: Keystore = {
    v: 1,
    pq: await encryptSeed(pq, p.password),
    hot: hotSeed ? await encryptSeed(hotSeed, p.password) : undefined,
    hotAddress: hotSeed ? Keypair.fromSeed(hotSeed).publicKey.toBase58() : undefined,
    createdAt: Date.now(),
    backupVerified: false,
  };
  await set("keystore", ks);
  await unlock(p.password);
}

export async function markBackupVerified() {
  const ks = await getKeystore();
  if (ks) await set("keystore", { ...ks, backupVerified: true });
}

export async function revealWords(password: string) {
  const ks = await getKeystore();
  if (!ks) throw new Error("No wallet yet.");
  return seedToWords(await decryptSeed(ks.pq, password));
}

/**
 * The built-in (hot) account's secret key, for a backup. It is not derived from the 24 words, on
 * purpose: one stolen backup must not hold both keys of a vault. Keep the two apart.
 */
export async function revealHotKey(password: string) {
  const ks = await getKeystore();
  if (!ks?.hot) throw new Error("There is no built-in account.");
  const seed = await decryptSeed(ks.hot, password);
  const kp = Keypair.fromSeed(seed);
  const bs58 = (await import("bs58")).default;
  return { address: kp.publicKey.toBase58(), secretKeyBase58: bs58.encode(kp.secretKey) };
}

export async function reset(password: string) {
  const ks = await getKeystore();
  if (ks) await decryptSeed(ks.pq, password); // must know the password
  await browser.storage.local.clear();
  await lock();
}

/* ------------------------------------------------------------------ journal (one key index, one intent) */

export const journal: IntentJournal & { all(): Promise<JournalEntry[]> } = {
  async get(vault, keyIndex) {
    const all = await get<Record<string, JournalEntry>>("journal", {});
    return all[`${vault}:${keyIndex}`];
  },
  async put(e) {
    const all = await get<Record<string, JournalEntry>>("journal", {});
    all[`${e.vault}:${e.keyIndex}`] = e;
    await set("journal", all);
  },
  async all() {
    return Object.values(await get<Record<string, JournalEntry>>("journal", {}));
  },
};

/* ------------------------------------------------------------------ vaults */

async function recordVault(v: VaultRecord) {
  const list = await getVaults();
  if (!list.some((x) => x.address === v.address && x.network === v.network)) await set("vaults", [...list, v]);
}

export async function removeVault(network: Network, address: string) {
  await set("vaults", (await getVaults()).filter((v) => !(v.network === network && v.address === address)));
}

/**
 * Find the hot account's vaults on chain and add any the list is missing: only those whose current
 * key hash comes from this seed (a vault of this owner made with another seed is a look-alike).
 */
export async function syncVaults(network: Network) {
  const s = await state();
  if (!s.hotAddress) return { added: 0, skipped: 0 };
  const { pq } = await secrets();
  const conn = await connection(network);
  const pid = programIdFor(network);
  const found = await findVaults(conn, pid, new PublicKey(s.hotAddress));
  let added = 0;
  let skipped = 0;
  for (const f of found) {
    if (!seedMatchesVault(pq, pid, f.address, f.state)) {
      skipped++;
      continue;
    }
    await recordVault({ network, address: f.address.toBase58(), owner: s.hotAddress, vaultId: f.state.vaultId.toString(), mode: "builtin", addedAt: Date.now() });
    added++;
  }
  return { added, skipped };
}

/**
 * For a dApp: which of these vaults hold a key of this seed. Reads each vault from the chain and
 * compares its stored key hash with this seed's key at the same index. Vaults that match and are
 * not in the list yet are added (an external owner's vaults after restoring the seed elsewhere).
 */
export async function checkVaults(network: Network, addresses: string[]): Promise<Record<string, boolean | null>> {
  const { pq } = await secrets();
  const conn = await connection(network);
  const pid = programIdFor(network);
  const out: Record<string, boolean | null> = {};
  for (const a of addresses.slice(0, 50)) {
    const v = await getVault(conn, pid, new PublicKey(a)).catch(() => null);
    if (!v) {
      out[a] = null;
      continue;
    }
    const ok = seedMatchesVault(pq, pid, v.address, v.state);
    out[a] = ok;
    if (ok) {
      const s = await state();
      const owner = v.state.owner.toBase58();
      await recordVault({ network, address: a, owner, vaultId: v.state.vaultId.toString(), mode: owner === s.hotAddress ? "builtin" : "external", addedAt: Date.now() });
    }
  }
  return out;
}

async function sendSigned(conn: Connection, ixs: TransactionInstruction[], signers: Keypair[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: signers[0]!.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  tx.sign(...signers);
  let sig: string;
  try {
    sig = await conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
  } catch (e: any) {
    const logs: string[] = (await e?.getLogs?.(conn).catch(() => [])) ?? [];
    throw new Error(explainError(e?.transactionError ?? e?.message ?? e, logs));
  }
  const c = await confirmSignature(conn, sig, lastValidBlockHeight);
  const t = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (c.err) throw new Error(explainError(c.err, t?.meta?.logMessages ?? []));
  return { signature: sig, slot: t?.slot ?? 0, computeUnits: t?.meta?.computeUnitsConsumed ?? 0 };
}

async function nextVaultId(conn: Connection, programId: PublicKey, owner: PublicKey) {
  const used = new Set((await findVaults(conn, programId, owner)).map((v) => v.state.vaultId));
  let id = 0n;
  while (used.has(id)) id++;
  return id;
}

/** Built-in owner: the hot account opens the vault itself. */
export async function openVaultBuiltin(network: Network) {
  const { pq, hot } = await secrets();
  if (!hot) throw new Error("There is no hot account in this wallet. Use an external owner from the site.");
  const conn = await connection(network);
  const programId = programIdFor(network);
  const vaultId = await nextVaultId(conn, programId, hot.publicKey);
  const o = openVault(pq, programId, hot.publicKey, vaultId);
  const r = await sendSigned(conn, [o.instruction], [hot]);
  await recordVault({ network, address: o.vault.toBase58(), owner: hot.publicKey.toBase58(), vaultId: vaultId.toString(), mode: "builtin", addedAt: Date.now() });
  return { vault: o.vault.toBase58(), vaultId: vaultId.toString(), ...r };
}

/** External owner: the site's wallet signs InitVault; the extension only gives the first key's hash. */
export async function openVaultExternal(network: Network, owner: string, vaultId: string) {
  const { pq } = await secrets();
  const o = openVault(pq, programIdFor(network), new PublicKey(owner), BigInt(vaultId));
  await recordVault({ network, address: o.vault.toBase58(), owner, vaultId, mode: "external", addedAt: Date.now() });
  return { vault: o.vault.toBase58(), pkHash0: toBase64(o.pkHash0), bump: o.bump, instruction: serializeIx(o.instruction) };
}

export interface SerializedIx {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}
export function serializeIx(ix: TransactionInstruction): SerializedIx {
  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: toBase64(new Uint8Array(ix.data)),
  };
}

export interface WithdrawParams {
  network: Network;
  vault: string;
  owner: string;
  action: Action;
  mint?: string | null;
  amount: string;
  destination: string;
  destinationTokenAccount?: string;
  vaultTokenAccount?: string;
  keyIndex?: string;
}

async function request(p: WithdrawParams): Promise<{ req: WithdrawalRequest; conn: Connection }> {
  const { pq } = await secrets();
  const conn = await connection(p.network);
  const programId = programIdFor(p.network);
  const v = await getVault(conn, programId, new PublicKey(p.vault));
  if (!v) throw new Error("No Lean Key vault at this address on this network.");
  if (p.keyIndex !== undefined && BigInt(p.keyIndex) !== v.state.keyIndex)
    throw new Error(`The vault is at key #${v.state.keyIndex}, not #${p.keyIndex}. Refresh and try again.`);
  return {
    conn,
    req: {
      seed: pq,
      programId,
      owner: new PublicKey(p.owner),
      vault: new PublicKey(p.vault),
      keyIndex: v.state.keyIndex,
      action: p.action,
      mint: p.mint ? new PublicKey(p.mint) : null,
      amount: BigInt(p.amount),
      destination: new PublicKey(p.destination),
      destinationTokenAccount: p.destinationTokenAccount ? new PublicKey(p.destinationTokenAccount) : undefined,
      vaultTokenAccount: p.vaultTokenAccount ? new PublicKey(p.vaultTokenAccount) : undefined,
    },
  };
}

/** External owner: check, sign the one-time hash signature, and hand back the instructions. */
export async function signIntent(p: WithdrawParams) {
  const { req, conn } = await request(p);
  const prepared = await prepareSend(conn, req, journal, req.owner);
  return {
    keyIndex: req.keyIndex.toString(),
    intent: toBase64(prepared.prepared.intentBytes),
    signature: toBase64(prepared.prepared.signature),
    nextPkHash: toBase64(prepared.prepared.nextPkHash),
    instructions: prepared.instructions.map(serializeIx),
    simulatedUnits: prepared.simulatedUnits,
  };
}

/**
 * Shown before the user approves an intent: every check except the one-time signature, run against
 * the chain with a placeholder signature. Uses no key and writes nothing to the journal.
 */
export async function previewIntent(p: WithdrawParams) {
  try {
    const { req, conn } = await request(p);
    const { vault, pre } = await preflight(conn, req, req.owner);
    const dest = BigInt(await conn.getBalance(req.destination, "confirmed"));
    const owner = BigInt(await conn.getBalance(req.owner, "confirmed"));
    const pending = await journal.get(p.vault, req.keyIndex);
    return {
      ok: true as const,
      vaultLamports: vault.lamports.toString(),
      available: vault.available.toString(),
      destinationLamports: dest.toString(),
      ownerLamports: owner.toString(),
      createsTokenAccount: pre.length > 0,
      keyAlreadySigned: !!pending && !pending.settled,
    };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Built-in owner: both signatures here, then send. */
export async function withdrawBuiltin(p: Omit<WithdrawParams, "owner">) {
  const { hot } = await secrets();
  if (!hot) throw new Error("No hot account: this vault's owner is an external wallet. Withdraw from the site.");
  const { req, conn } = await request({ ...p, owner: hot.publicKey.toBase58() });
  const prepared = await prepareSend(conn, req, journal, hot.publicKey);
  const r = await sendSigned(conn, prepared.instructions, [hot]);
  const e = await journal.get(p.vault, req.keyIndex);
  if (e) await journal.put({ ...e, settled: true, txSignature: r.signature });
  return { ...r, keyFrom: req.keyIndex.toString(), keyTo: (req.keyIndex + 1n).toString() };
}

/* ------------------------------------------------------------------ hot account */

export async function hotSend(network: Network, to: string, amount: string, mint?: string) {
  const { hot } = await secrets();
  if (!hot) throw new Error("No hot account.");
  const conn = await connection(network);
  const dest = new PublicKey(to);
  if (!mint) return sendSigned(conn, [SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: dest, lamports: BigInt(amount) })], [hot]);
  const m = await getMint(conn, new PublicKey(mint));
  const { ata, instruction } = createAtaIdempotentIx(hot.publicKey, dest, m.mint, m.tokenProgram);
  return sendSigned(conn, [
    instruction,
    transferCheckedIx({ source: associatedTokenAddress(hot.publicKey, m.mint, m.tokenProgram), mint: m.mint, destination: ata, authority: hot.publicKey, amount: BigInt(amount), decimals: m.decimals, tokenProgram: m.tokenProgram }),
  ], [hot]);
}

export async function hotSignTransactions(txs: string[], send: boolean, network: Network) {
  const { hot } = await secrets();
  if (!hot) throw new Error("No hot account to sign with.");
  const out: string[] = [];
  const conn = send ? await connection(network) : null;
  for (const b64 of txs) {
    const tx = VersionedTransaction.deserialize(fromBase64(b64));
    tx.sign([hot]);
    if (conn) {
      const sig = await conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
      out.push(sig);
    } else out.push(toBase64(tx.serialize()));
  }
  return out;
}

export async function hotSignMessage(messageB64: string) {
  const { hot } = await secrets();
  if (!hot) throw new Error("No hot account to sign with.");
  const msg = fromBase64(messageB64);
  return { signature: toBase64(ed25519.sign(msg, hot.secretKey.slice(0, 32))), publicKey: hot.publicKey.toBase58() };
}

/* ------------------------------------------------------------------ connected sites */

export async function grantSite(origin: string, accounts: string[]) {
  const sites = await getSites();
  sites[origin] = { origin, connectedAt: Date.now(), accounts };
  await set("sites", sites);
}
export async function revokeSite(origin: string) {
  const sites = await getSites();
  delete sites[origin];
  await set("sites", sites);
}
