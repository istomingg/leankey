/**
 * Wallets the connect dialog lists. Installed ones are found through the Wallet Standard; this
 * catalog says where to get the ones that are not installed, and how to open the site inside a
 * wallet's in-app browser on a phone. Lean Key is always first.
 */
export interface CatalogWallet {
  id: string;
  name: string;
  /** Lowercase fragments matched against Wallet Standard names. */
  match: string[];
  install: string;
  browse?: (url: string) => string;
  icon: string;
  note?: string;
}

const enc = encodeURIComponent;

export const LEANKEY_ENTRY: CatalogWallet = {
  id: "twokey",
  name: "Lean Key",
  match: ["lean key"],
  install: "/extension",
  icon: "/mark.svg",
  note: "Holds the post-quantum key. Needed for every vault.",
};

export const WALLET_CATALOG: CatalogWallet[] = [
  LEANKEY_ENTRY,
  { id: "phantom", name: "Phantom", match: ["phantom"], install: "https://phantom.com/download", browse: (u) => `https://phantom.app/ul/browse/${enc(u)}?ref=${enc(new URL(u).origin)}`, icon: "/wallets/phantom.svg" },
  { id: "solflare", name: "Solflare", match: ["solflare"], install: "https://solflare.com/download", browse: (u) => `https://solflare.com/ul/v1/browse/${enc(u)}?ref=${enc(new URL(u).origin)}`, icon: "/wallets/solflare.svg" },
  { id: "backpack", name: "Backpack", match: ["backpack"], install: "https://backpack.app/downloads", browse: (u) => `https://backpack.app/ul/v1/browse/${enc(u)}?ref=${enc(new URL(u).origin)}`, icon: "/wallets/backpack.png" },
  { id: "okx", name: "OKX Wallet", match: ["okx"], install: "https://www.okx.com/web3", browse: (u) => `okx://wallet/dapp/url?dappUrl=${enc(u)}`, icon: "/wallets/okx.png" },
  { id: "coinbase", name: "Coinbase Wallet", match: ["coinbase"], install: "https://www.coinbase.com/wallet/downloads", browse: (u) => `https://go.cb-w.com/dapp?cb_url=${enc(u)}`, icon: "/wallets/coinbase.svg" },
  { id: "trust", name: "Trust Wallet", match: ["trust"], install: "https://trustwallet.com/download", browse: (u) => `https://link.trustwallet.com/open_url?coin_id=501&url=${enc(u)}`, icon: "/wallets/trust.svg" },
  { id: "bitget", name: "Bitget Wallet", match: ["bitget", "bitkeep"], install: "https://web3.bitget.com/en/wallet-download", icon: "/wallets/bitget.svg" },
  { id: "magiceden", name: "Magic Eden", match: ["magic eden"], install: "https://wallet.magiceden.io/download", icon: "/wallets/magiceden.svg" },
  { id: "jupiter", name: "Jupiter", match: ["jupiter"], install: "https://jup.ag/mobile", icon: "/wallets/jupiter.png" },
  { id: "exodus", name: "Exodus", match: ["exodus"], install: "https://www.exodus.com/download/", icon: "/wallets/exodus.svg" },
  { id: "glow", name: "Glow", match: ["glow"], install: "https://glow.app/download", icon: "/wallets/glow.png" },
  { id: "nightly", name: "Nightly", match: ["nightly"], install: "https://nightly.app/download", icon: "/wallets/nightly.svg" },
  { id: "brave", name: "Brave Wallet", match: ["brave"], install: "https://brave.com/wallet/", icon: "/wallets/brave.svg" },
];

export function catalogEntryFor(walletName: string): CatalogWallet | undefined {
  const name = walletName.toLowerCase();
  return WALLET_CATALOG.find((w) => w.match.some((m) => name.includes(m)));
}

export function isMobile(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
