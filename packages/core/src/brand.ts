/**
 * The one place the product's name, ticker, tagline and program addresses live.
 * The site, the extension, the CLI and the docs read them from here and nowhere else.
 */
export const NAME = "Lean Key";
export const TICKER = "LEANKEY";
export const TAGLINE = "Two keys. One vault. Nothing to steal.";
export const DESCRIPTION =
  "A non-custodial Solana vault that needs your wallet's signature and a post-quantum hash signature for every withdrawal. Formally verified in Lean.";

export type Network = "localnet" | "devnet" | "mainnet";

/**
 * The program's address on each network. Localnet uses the deterministic keypair in
 * scripts/localnet/program-keypair.json. Devnet is written by scripts/deploy-devnet.ts after a
 * deploy. Mainnet was deployed on 2026-12-03 from the same release build.
 */
export const PROGRAM_ID: Record<Network, string> = {
  localnet: "TwoKWxqD6kL6ow9bAEZ3Kir9hUFKbocX4LZR4j5R3W6",
  devnet: "TwoKhewkScEnH75rbs9nC5ScrsFQT93DrHsSSZvpVHn",
  mainnet: "KeyW6VkKqn3awBMcun9aLPKJuCP77BFM7KE66CyzCjE",
};

export const DEFAULT_RPC: Record<Network, string> = {
  localnet: "http://127.0.0.1:8899",
  devnet: "https://api.devnet.solana.com",
  mainnet: "https://api.mainnet-beta.solana.com",
};

export const LINKS = {
  docs: "/docs",
  github: "https://github.com/istomingg/leankey",
  leanSvm: "https://github.com/aeyakovenko/lean-svm",
};

/** The recommended cap per vault on mainnet while the program is unaudited (SOL). */
export const DEFAULT_MAINNET_LIMIT_SOL = 10;
