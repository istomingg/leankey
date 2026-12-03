/**
 * Content script: puts the page wallet (injected.js) into the page and relays its requests to the
 * background. It never sees a key; it only forwards messages, tagged with the page's real origin
 * by the browser (sender.url), not by anything the page says.
 */
import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";
import { injectScript } from "wxt/utils/inject-script";

const ALLOWED = new Set([
  "status", "connect", "disconnect", "signTransaction", "signMessage",
  "getVaults", "openVault", "signIntent", "pendingIntent", "checkVaults",
]);

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_start",
  allFrames: false,
  async main() {
    window.addEventListener("message", async (event) => {
      if (event.source !== window) return;
      const m = event.data;
      if (!m || m.source !== "twokey-page" || typeof m.id !== "string" || !ALLOWED.has(m.type)) return;
      let reply: { ok: boolean; result?: unknown; error?: string };
      try {
        reply = (await browser.runtime.sendMessage({ dapp: m.type, payload: m.payload })) ?? { ok: false, error: "No answer from Lean Key" };
      } catch (e) {
        reply = { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
      window.postMessage({ source: "twokey-content", id: m.id, ...reply }, window.location.origin);
    });
    await injectScript("/injected.js", { keepInDom: false });
  },
});
