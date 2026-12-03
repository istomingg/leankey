import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";
import pkg from "./package.json";

// One code base: chrome (Chrome, Brave, Arc, Opera), edge, firefox (MV3), safari (via Xcode).
export default defineConfig({
  // the store reviewers' source archive: code only, no test output
  zip: { excludeSources: ["tests/screens/**", "tests/e2e-report.json", "store/screenshots/**", ".output/**"] },
  modules: ["@wxt-dev/module-react"],
  srcDir: ".",
  outDir: ".output",
  vite: () => ({
    plugins: [tailwindcss()],
    define: { "process.env.NODE_DEBUG": "false" },
    build: { chunkSizeWarningLimit: 2000 },
  }),
  manifest: ({ browser }) => ({
    name: "Lean Key",
    short_name: "Lean Key",
    version: pkg.version,
    description: "Two keys. One vault. Nothing to steal. A Solana vault that needs your wallet's signature and a post-quantum hash signature for every withdrawal.",
    permissions: ["storage", "alarms"],
    host_permissions: [
      "https://api.devnet.solana.com/*",
      "https://api.mainnet-beta.solana.com/*",
      "http://127.0.0.1:8899/*",
      "http://localhost:8899/*",
      "https://api.coingecko.com/*",
    ],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
    web_accessible_resources: [{ resources: ["injected.js"], matches: ["<all_urls>"] }],
    action: { default_title: "Lean Key" },
    icons: { 16: "icon/16.png", 32: "icon/32.png", 48: "icon/48.png", 128: "icon/128.png" },
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            // Lean Key sends nothing anywhere but the RPC you choose (and CoinGecko for the USD price, which can be turned off)
            gecko: { id: "wallet@twokey.dev", strict_min_version: "140.0", data_collection_permissions: { required: ["none"] } },
          },
        }
      : {}),
  }),
});
