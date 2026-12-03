/**
 * Runs in the web page: the Lean Key wallet, registered with the Wallet Standard so any Solana dApp
 * finds it. It holds no keys; every call is a message to the content script and on to the background.
 */
import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { registerWallet, ReadonlyWalletAccount, type Wallet, type WalletAccount } from "@wallet-standard/core";
import { MARK_DATA_URI } from "@/src/lib/icon";

const CHAINS = ["solana:mainnet", "solana:devnet", "solana:localnet"] as const;
const SOLANA_FEATURES = ["solana:signTransaction", "solana:signAndSendTransaction", "solana:signMessage"] as const;

let seq = 0;
function call<T>(type: string, payload?: unknown): Promise<T> {
  const id = `${Date.now()}-${++seq}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const m = event.data;
      if (!m || m.source !== "twokey-content" || m.id !== id) return;
      window.removeEventListener("message", onMessage);
      if (m.ok) resolve(m.result as T);
      else reject(new Error(m.error ?? "Lean Key request failed"));
    };
    window.addEventListener("message", onMessage);
    window.postMessage({ source: "twokey-page", id, type, payload }, window.location.origin);
  });
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function unbs58(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(ALPHABET.indexOf(c));
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

interface RawAccount {
  address: string;
  publicKey: number[];
}

class TwokeyWallet implements Wallet {
  readonly version = "1.0.0" as const;
  readonly name = "Lean Key";
  readonly icon = MARK_DATA_URI;
  readonly chains = CHAINS;
  #accounts: WalletAccount[] = [];
  #listeners: ((p: { accounts?: readonly WalletAccount[] }) => void)[] = [];

  get accounts() {
    return this.#accounts;
  }

  #set(raw: RawAccount[]) {
    this.#accounts = raw.map(
      (a) => new ReadonlyWalletAccount({ address: a.address, publicKey: Uint8Array.from(a.publicKey), chains: CHAINS, features: SOLANA_FEATURES, label: "Lean Key hot account", icon: MARK_DATA_URI }),
    );
    for (const l of this.#listeners) l({ accounts: this.#accounts });
  }

  get features() {
    return {
      "standard:connect": {
        version: "1.0.0" as const,
        connect: async (input?: { silent?: boolean }) => {
          const r = await call<{ accounts: RawAccount[] }>("connect", { silent: !!input?.silent });
          this.#set(r.accounts);
          return { accounts: this.#accounts };
        },
      },
      "standard:disconnect": {
        version: "1.0.0" as const,
        disconnect: async () => {
          await call("disconnect");
          this.#set([]);
        },
      },
      "standard:events": {
        version: "1.0.0" as const,
        on: (event: "change", listener: (p: { accounts?: readonly WalletAccount[] }) => void) => {
          if (event !== "change") return () => {};
          this.#listeners.push(listener);
          return () => {
            this.#listeners = this.#listeners.filter((l) => l !== listener);
          };
        },
      },
      "solana:signTransaction": {
        version: "1.0.0" as const,
        supportedTransactionVersions: ["legacy", 0] as const,
        signTransaction: async (...inputs: { transaction: Uint8Array; chain?: string }[]) => {
          const signed = await call<string[]>("signTransaction", { transactions: inputs.map((i) => b64(i.transaction)), chain: inputs[0]?.chain, send: false });
          return signed.map((s) => ({ signedTransaction: unb64(s) }));
        },
      },
      "solana:signAndSendTransaction": {
        version: "1.0.0" as const,
        supportedTransactionVersions: ["legacy", 0] as const,
        signAndSendTransaction: async (...inputs: { transaction: Uint8Array; chain: string }[]) => {
          const sigs = await call<string[]>("signTransaction", { transactions: inputs.map((i) => b64(i.transaction)), chain: inputs[0]?.chain, send: true });
          return sigs.map((s) => ({ signature: unbs58(s) }));
        },
      },
      "solana:signMessage": {
        version: "1.0.0" as const,
        signMessage: async (...inputs: { message: Uint8Array }[]) => {
          const out = [];
          for (const i of inputs) {
            const r = await call<{ signature: string }>("signMessage", { message: b64(i.message) });
            out.push({ signedMessage: i.message, signature: unb64(r.signature) });
          }
          return out;
        },
      },
      // Lean Key's own features: the post-quantum half of a vault.
      "twokey:status": { version: "1.0.0" as const, status: () => call("status") },
      "twokey:getVaults": { version: "1.0.0" as const, getVaults: (network?: string) => call("getVaults", { network }) },
      "twokey:openVault": { version: "1.0.0" as const, openVault: (p: { network: string; owner: string; vaultId: string }) => call("openVault", p) },
      "twokey:signIntent": { version: "1.0.0" as const, signIntent: (p: Record<string, unknown>) => call("signIntent", p) },
      "twokey:pendingIntent": { version: "1.0.0" as const, pendingIntent: (p: { vault: string; keyIndex: string }) => call("pendingIntent", p) },
      "twokey:checkVaults": { version: "1.0.0" as const, checkVaults: (p: { network: string; vaults: string[] }) => call("checkVaults", p) },
    };
  }
}

export default defineUnlistedScript(() => {
  const wallet = new TwokeyWallet();
  registerWallet(wallet);
  // reconnect quietly on pages the user already connected
  call<{ accounts: RawAccount[]; connected: boolean }>("status")
    .then((s) => {
      if (s.connected) wallet.features["standard:connect"].connect({ silent: true }).catch(() => {});
    })
    .catch(() => {});
});
