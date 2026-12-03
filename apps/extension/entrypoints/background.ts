/**
 * The service worker: the only place keys are used. Extension pages talk to it with
 * `{ bg: type, ...payload }`; web pages reach it only through the content script with
 * `{ dapp: type, payload }`, and every dApp request that signs anything waits for the user in an
 * approval window.
 */
import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";
import { PublicKey } from "@solana/web3.js";
import { Action, decodeIntent, fromHex, getVault, type Network } from "@twokey/core";
import * as W from "@/src/lib/wallet";
import { describeTransactions } from "@/src/lib/describe";
import type { DappRequest, PendingApproval } from "@/src/lib/types";

type Handler = (p: any, sender: any) => Promise<unknown>;

const pending = new Map<string, PendingApproval & { resolve: (v: unknown) => void; reject: (e: Error) => void; windowId?: number }>();

async function approve(request: DappRequest): Promise<unknown> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending.set(id, { id, request, createdAt: Date.now(), resolve, reject });
    browser.windows
      .create({ url: browser.runtime.getURL(`/approve.html#${id}`), type: "popup", width: 400, height: 660, focused: true })
      .then((w) => {
        const p = pending.get(id);
        if (p && w) p.windowId = w.id;
      });
  });
}

function originOf(sender: any): string {
  const url = sender?.url ?? sender?.tab?.url;
  if (!url) throw new Error("Unknown origin");
  return new URL(url).origin;
}

async function requireGrant(origin: string) {
  const sites = await W.getSites();
  if (!sites[origin]) throw new Error("This site is not connected to Lean Key. Connect first.");
}

const asNetwork = (n: unknown): Network => {
  if (n === "localnet" || n === "devnet" || n === "mainnet") return n;
  throw new Error(`Unknown network ${String(n)}`);
};

function account(address: string) {
  return { address, publicKey: Array.from(new PublicKey(address).toBytes()) };
}

/* ------------------------------------------------------------------ dApp requests (from web pages) */

const dapp: Record<string, Handler> = {
  async status(_p, sender) {
    const s = await W.state();
    const sites = await W.getSites();
    const granted = !!sites[originOf(sender)];
    return { initialized: s.initialized, unlocked: s.unlocked, network: s.settings.network, connected: granted, accounts: granted && s.hotAddress ? [account(s.hotAddress)] : [] };
  },
  async connect(p, sender) {
    const origin = originOf(sender);
    const s = await W.state();
    const sites = await W.getSites();
    if (sites[origin] && s.unlocked) return { accounts: s.hotAddress ? [account(s.hotAddress)] : [] };
    if (p?.silent) return { accounts: [] };
    await approve({ kind: "connect", origin });
    const after = await W.state();
    await W.grantSite(origin, after.hotAddress ? [after.hotAddress] : []);
    return { accounts: after.hotAddress ? [account(after.hotAddress)] : [] };
  },
  async disconnect(_p, sender) {
    await W.revokeSite(originOf(sender));
    return true;
  },
  async signTransaction(p, sender) {
    const origin = originOf(sender);
    await requireGrant(origin);
    const req: DappRequest = { kind: "signTransaction", origin, transactions: p.transactions, send: !!p.send, chain: p.chain };
    await approve(req);
    const network = p.chain ? asNetwork(String(p.chain).split(":")[1]) : (await W.getSettings()).network;
    return W.hotSignTransactions(p.transactions, !!p.send, network);
  },
  async signMessage(p, sender) {
    const origin = originOf(sender);
    await requireGrant(origin);
    await approve({ kind: "signMessage", origin, message: p.message });
    return W.hotSignMessage(p.message);
  },
  async getVaults(p, sender) {
    await requireGrant(originOf(sender));
    const network = p?.network ? asNetwork(p.network) : (await W.getSettings()).network;
    return (await W.getVaults()).filter((v) => v.network === network);
  },
  async openVault(p, sender) {
    const origin = originOf(sender);
    await requireGrant(origin);
    const req: DappRequest = { kind: "openVault", origin, network: asNetwork(p.network), owner: new PublicKey(p.owner).toBase58(), vaultId: String(BigInt(p.vaultId)) };
    await approve(req);
    return W.openVaultExternal(req.network, req.owner, req.vaultId);
  },
  async signIntent(p, sender) {
    const origin = originOf(sender);
    await requireGrant(origin);
    const req: DappRequest = {
      kind: "signIntent", origin, network: asNetwork(p.network), vault: new PublicKey(p.vault).toBase58(),
      owner: new PublicKey(p.owner).toBase58(), keyIndex: String(BigInt(p.keyIndex)), action: Number(p.action),
      mint: p.mint ?? null, amount: String(BigInt(p.amount ?? 0)), destination: new PublicKey(p.destination).toBase58(),
      destinationTokenAccount: p.destinationTokenAccount, vaultTokenAccount: p.vaultTokenAccount,
    };
    if (![1, 2, 3, 4].includes(req.action)) throw new Error("Unknown action");
    await approve(req);
    return W.signIntent({ ...req, action: req.action as Action });
  },
  async checkVaults(p, sender) {
    await requireGrant(originOf(sender));
    if (!Array.isArray(p.vaults)) throw new Error("vaults must be a list of addresses");
    return W.checkVaults(asNetwork(p.network), p.vaults.map((a: string) => new PublicKey(a).toBase58()));
  },
  async pendingIntent(p, sender) {
    await requireGrant(originOf(sender));
    const e = await W.journal.get(new PublicKey(p.vault).toBase58(), BigInt(p.keyIndex));
    if (!e) return null;
    const i = decodeIntent(fromHex(e.intentHex));
    return {
      keyIndex: e.keyIndex, createdAt: e.createdAt, action: i.action, amount: i.amount.toString(),
      asset: i.asset?.toBase58() ?? null, destination: i.destination.toBase58(),
    };
  },
};

/* ------------------------------------------------------------------ extension pages */

const pages: Record<string, Handler> = {
  state: () => W.state(),
  newWords: async () => W.newSeedWords(),
  create: (p) => W.create(p),
  unlock: (p) => W.unlock(p.password),
  lock: () => W.lock(),
  revealWords: (p) => W.revealWords(p.password),
  revealHotKey: (p) => W.revealHotKey(p.password),
  markBackupVerified: () => W.markBackupVerified(),
  reset: (p) => W.reset(p.password),
  setSettings: (p) => W.setSettings(p),
  rpcFor: (p) => W.rpcFor(asNetwork(p.network)),
  syncVaults: (p) => W.syncVaults(asNetwork(p.network)),
  removeVault: (p) => W.removeVault(asNetwork(p.network), p.address),
  openVaultBuiltin: (p) => W.openVaultBuiltin(asNetwork(p.network)),
  withdrawBuiltin: (p) => W.withdrawBuiltin({ ...p, network: asNetwork(p.network) }),
  hotSend: (p) => W.hotSend(asNetwork(p.network), p.to, p.amount, p.mint),
  journal: () => W.journal.all(),
  sites: async () => Object.values(await W.getSites()),
  revokeSite: (p) => W.revokeSite(p.origin),
  vaultInfo: async (p) => {
    const network = asNetwork(p.network);
    const conn = await W.connection(network);
    const v = await getVault(conn, W.programIdFor(network), new PublicKey(p.address));
    return v && JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? Array.from(x) : x)));
  },
  approvalGet: async (p) => {
    const a = pending.get(p.id);
    return a ? { id: a.id, request: a.request, createdAt: a.createdAt } : null;
  },
  previewIntent: async (p) => {
    const a = pending.get(p.id);
    if (!a || a.request.kind !== "signIntent") throw new Error("No such intent request.");
    const r = a.request;
    return W.previewIntent({
      network: r.network, vault: r.vault, owner: r.owner, action: r.action as Action, mint: r.mint, amount: r.amount,
      destination: r.destination, destinationTokenAccount: r.destinationTokenAccount, vaultTokenAccount: r.vaultTokenAccount, keyIndex: r.keyIndex,
    });
  },
  approvalResolve: async (p) => {
    const a = pending.get(p.id);
    if (!a) return false;
    pending.delete(p.id);
    if (p.approved) a.resolve(true);
    else a.reject(new Error("The user rejected the request."));
    if (a.windowId !== undefined) browser.windows.remove(a.windowId).catch(() => {});
    return true;
  },
  describeTransactions: async (p) => {
    const s = await W.state();
    const network = p.chain ? asNetwork(String(p.chain).split(":")[1]) : s.settings.network;
    return describeTransactions(await W.connection(network), p.transactions, s.hotAddress);
  },
};

export default defineBackground(() => {
  browser.alarms.create("autolock", { periodInMinutes: 1 });
  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === "autolock") W.checkAutoLock();
  });
  browser.windows.onRemoved.addListener((windowId) => {
    for (const [id, a] of pending) {
      if (a.windowId === windowId) {
        pending.delete(id);
        a.reject(new Error("The user closed the approval window."));
      }
    }
  });
  browser.runtime.onMessage.addListener((msg: any, sender: any, sendResponse: (r: unknown) => void) => {
    // extension pages (popup, full tab, approval window) have an extension URL; content scripts
    // run in web pages and carry the page's URL
    const fromExtension = sender?.id === browser.runtime.id && String(sender?.url ?? "").startsWith(browser.runtime.getURL("/"));
    let run: Promise<unknown> | null = null;
    if (msg?.bg && fromExtension && pages[msg.bg]) run = pages[msg.bg]!(msg, sender);
    else if (msg?.dapp && !fromExtension && sender?.tab && dapp[msg.dapp]) run = dapp[msg.dapp]!(msg.payload ?? {}, sender);
    if (!run) return false;
    run.then(
      (result) => sendResponse({ ok: true, result }),
      (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
    );
    return true;
  });
});
