#!/usr/bin/env bun
/**
 * Extension e2e in a real Chromium with the built extension loaded, against a real local
 * validator running the Lean Key program: `bun run e2e` in apps/extension.
 *
 *  - onboarding: new seed, backup quiz (a wrong answer is refused), password, hot account
 *  - lock / unlock, wrong password refused
 *  - built-in owner: open a vault, deposit, withdraw SOL through the UI, key #0 → #1 on chain
 *  - external owner: a dApp's own wallet opens a vault and withdraws; the extension adds only the
 *    hash signature after the user approves; the journal rule refuses a second intent per key
 *  - a third-party dApp through the Wallet Standard: connect, signMessage, signAndSendTransaction,
 *    and a rejected request
 *
 * Prints "N/N passed", writes tests/e2e-report.json and screenshots in tests/screens/.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { PROGRAM_ID, getVault } from "@twokey/core";

declare const chrome: any;
const EXT = join(import.meta.dir, "..");
const ROOT = join(EXT, "../..");
const OUT = join(EXT, ".output/chrome-mv3");
const SCREENS = join(import.meta.dir, "screens");
const PORT = 6190;
const DAPP = `http://localhost:${PORT}`;
const RPC = "http://127.0.0.1:8899";
const PASSWORD = "e2e extension password";
const conn = new Connection(RPC, "confirmed");
const programId = new PublicKey(PROGRAM_ID.localnet);
const LOCALNET_ENV = { ...process.env, LEANKEY_LOCALNET_DIR: join(ROOT, ".localnet/ext-e2e"), NO_COLOR: "1" };

interface Check { name: string; ok: boolean; detail: string; ms: number }
const checks: Check[] = [];
let failPage: Page | null = null;
async function check(name: string, fn: () => Promise<string | void>) {
  const t = Date.now();
  try {
    const detail = (await fn()) ?? "";
    checks.push({ name, ok: true, detail, ms: Date.now() - t });
    console.log(`  ok    ${name}${detail ? `  (${detail})` : ""}`);
  } catch (e) {
    const detail = e instanceof Error ? e.message.split("\n")[0]! : String(e);
    checks.push({ name, ok: false, detail, ms: Date.now() - t });
    console.log(`  FAIL  ${name}\n        ${detail}`);
    if (failPage) {
      const shown = await failPage.locator('[role="alert"]').allTextContents().catch(() => []);
      if (shown.length) console.log(`        page says: ${shown.join(" | ")}`);
      await failPage.screenshot({ path: join(SCREENS, `fail-${checks.length}.png`) }).catch(() => {});
    }
  }
}
function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(msg);
}

async function airdrop(to: PublicKey, sol: number) {
  const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
}

/** Run a dApp call that needs the user, answer it in the approval window, return its result. */
async function withApproval<T>(ctx: BrowserContext, call: () => Promise<T>, answer: "approve" | "reject", shot?: string, expectText?: string): Promise<T> {
  const win = ctx.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html"), timeout: 20_000 });
  const result = call();
  result.catch(() => {});
  const page = await win;
  await page.waitForLoadState("domcontentloaded");
  const button = answer === "reject" ? page.getByRole("button", { name: "Reject" }) : page.getByRole("button", { name: /^(Approve|Connect|Create)$/ });
  await button.waitFor({ timeout: 20_000 });
  // give clear signing a moment to decode and simulate, so the screenshot shows it
  await page.waitForFunction(() => !document.body.innerText.includes("Decoding and simulating"), null, { timeout: 20_000 });
  if (expectText) await page.getByText(expectText).first().waitFor({ timeout: 30_000 });
  if (shot) await page.screenshot({ path: join(SCREENS, `${shot}.png`) });
  await button.click();
  return result;
}

async function bg<T>(page: Page, type: string, payload: Record<string, unknown> = {}): Promise<T> {
  const r = await page.evaluate(([t, p]) => chrome.runtime.sendMessage({ bg: t, ...(p as object) }), [type, payload] as const);
  if (!r?.ok) throw new Error(r?.error ?? "no answer");
  return r.result as T;
}

async function main() {
  rmSync(SCREENS, { recursive: true, force: true });
  mkdirSync(SCREENS, { recursive: true });

  console.log("building the extension…");
  const b = spawnSync(join(EXT, "node_modules/.bin/wxt"), ["build"], { cwd: EXT, encoding: "utf8" });
  if (b.status !== 0) throw new Error(b.stderr || b.stdout);

  console.log("starting localnet…");
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: LOCALNET_ENV });
  const up = spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--detach", "--reset"], { cwd: ROOT, env: LOCALNET_ENV, encoding: "utf8" });
  if (up.status !== 0) throw new Error(`localnet failed: ${up.stderr || up.stdout}`);

  const bundle = await Bun.build({ entrypoints: [join(import.meta.dir, "dapp/app.ts")], target: "browser" });
  if (!bundle.success) throw new Error(bundle.logs.join("\n"));
  const appJs = await bundle.outputs[0]!.text();
  const server = Bun.serve({
    port: PORT,
    fetch(req) {
      const u = new URL(req.url);
      if (u.pathname === "/app.js") return new Response(appJs, { headers: { "content-type": "text/javascript" } });
      return new Response(Bun.file(join(import.meta.dir, "dapp/index.html")));
    },
  });

  const profile = join(ROOT, ".localnet/ext-e2e/chrome-profile");
  rmSync(profile, { recursive: true, force: true });
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${OUT}`, `--load-extension=${OUT}`],
  });

  try {
    let [sw] = ctx.serviceWorkers();
    sw ??= await ctx.waitForEvent("serviceworker");
    const extId = new URL(sw.url()).host;
    const url = (p: string) => `chrome-extension://${extId}/${p}`;

    const manage = await ctx.newPage();
    await manage.goto(url("manage.html"));
    failPage = manage;
    let hot = "";
    let words: string[] = [];

    await check("onboarding: create a seed, wrong backup answers are refused, the right ones pass", async () => {
      await manage.getByRole("button", { name: "Create", exact: true }).click();
      await manage.getByText("A hot account in this extension").click();
      await manage.getByRole("button", { name: "Continue" }).click();
      const cells = await manage.locator(".grid-cols-3 > div").allTextContents();
      words = cells.map((c) => c.trim().split(/\s+/)[1]!);
      assert(words.length === 24, `expected 24 words, saw ${words.length}`);
      await manage.screenshot({ path: join(SCREENS, "onboarding-words.png") });
      await manage.getByLabel("I wrote them down on paper.").check();
      await manage.getByRole("button", { name: "Continue" }).click();
      const inputs = manage.locator('input[aria-label^="Word number"]');
      const n = await inputs.count();
      assert(n === 3, `expected 3 quiz inputs, saw ${n}`);
      for (let i = 0; i < n; i++) await inputs.nth(i).fill("zzz");
      await manage.getByRole("button", { name: "Check" }).click();
      await manage.getByText("One of the words does not match").waitFor();
      for (let i = 0; i < n; i++) {
        const pos = Number((await inputs.nth(i).getAttribute("aria-label"))!.replace(/\D/g, ""));
        await inputs.nth(i).fill(words[pos - 1]!);
      }
      await manage.getByRole("button", { name: "Check" }).click();
      await manage.getByLabel("Password", { exact: true }).fill(PASSWORD);
      await manage.getByLabel("Password again").fill(PASSWORD);
      await manage.getByRole("button", { name: "Create wallet" }).click();
      await manage.getByRole("button", { name: "Settings" }).waitFor({ timeout: 30_000 });
      const s = await bg<{ initialized: boolean; unlocked: boolean; hotAddress: string; backupVerified: boolean }>(manage, "state");
      assert(s.initialized && s.unlocked && s.backupVerified && s.hotAddress, "state after onboarding is wrong");
      hot = s.hotAddress;
      return `hot account ${hot.slice(0, 4)}…`;
    });

    await check("the seed in storage is encrypted: no word of it is readable", async () => {
      const raw = await manage.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
      const leaked = words.filter((w) => w.length > 4 && raw.includes(`"${w}"`));
      assert(!raw.includes(words.slice(0, 3).join(" ")), "the seed phrase is in storage");
      assert(leaked.length === 0, `words in storage: ${leaked.join(",")}`);
    });

    await check("settings: switch to localnet", async () => {
      await manage.getByRole("button", { name: "Settings" }).click();
      await manage.getByRole("button", { name: "localnet", exact: true }).click();
      await manage.waitForFunction(() => document.body.innerText.includes("on localnet"));
      await manage.getByRole("button", { name: "← Vaults" }).click();
    });

    await check("lock, a wrong password is refused, the right one unlocks", async () => {
      await manage.getByRole("button", { name: "Lock" }).click();
      await manage.getByText("Unlock Lean Key").waitFor();
      await manage.getByLabel("Password").fill("not the password");
      await manage.getByRole("button", { name: "Unlock" }).click();
      await manage.getByText("Wrong password.").waitFor();
      await manage.getByLabel("Password").fill(PASSWORD);
      await manage.getByRole("button", { name: "Unlock" }).click();
      await manage.getByRole("button", { name: "Settings" }).waitFor();
    });

    let builtinVault = "";
    await check("built-in owner: open a vault from the UI", async () => {
      await airdrop(new PublicKey(hot), 5);
      await manage.getByRole("button", { name: "Open a vault" }).click();
      await manage.getByText(/^opened /).waitFor({ timeout: 30_000 });
      const s = await bg<{ vaults: { address: string; mode: string; network: string }[] }>(manage, "state");
      const v = s.vaults.find((x) => x.network === "localnet" && x.mode === "builtin");
      assert(v, "vault not recorded");
      builtinVault = v.address;
      const onChain = await getVault(conn, programId, new PublicKey(v.address));
      assert(onChain && onChain.state.keyIndex === 0n && onChain.state.owner.toBase58() === hot, "vault on chain is wrong");
      return `${v.address.slice(0, 4)}…, key #0`;
    });

    const dest1 = Keypair.generate().publicKey;
    await check("built-in owner: withdraw 0.5 SOL through the UI, key #0 → #1 on chain", async () => {
      await airdrop(new PublicKey(builtinVault), 2);
      await manage.reload();
      await manage.getByText("built-in owner").first().click();
      await manage.getByRole("button", { name: "Withdraw SOL" }).waitFor();
      await manage.screenshot({ path: join(SCREENS, "vault.png") });
      await manage.getByRole("button", { name: "Withdraw SOL" }).click();
      await manage.getByLabel("Amount").fill("0.5");
      await manage.getByLabel("Destination").fill(dest1.toBase58());
      await manage.getByRole("button", { name: "Review" }).click();
      await manage.screenshot({ path: join(SCREENS, "withdraw-review.png") });
      await manage.getByRole("button", { name: "Sign with both keys and send" }).click();
      await manage.getByText("Sent", { exact: true }).waitFor({ timeout: 60_000 });
      const bal = await conn.getBalance(dest1, "confirmed");
      assert(bal === 0.5 * LAMPORTS_PER_SOL, `destination has ${bal}`);
      const v = await getVault(conn, programId, new PublicKey(builtinVault));
      assert(v?.state.keyIndex === 1n, `key index is ${v?.state.keyIndex}`);
      const cuText = await manage.locator("text=/ CU$/").first().textContent();
      return cuText?.trim() ?? "";
    });

    await check("the journal recorded key #0's intent and marked it settled", async () => {
      const j = await bg<{ vault: string; keyIndex: string; settled?: boolean; txSignature?: string }[]>(manage, "journal");
      const e = j.find((x) => x.vault === builtinVault && x.keyIndex === "0");
      assert(e?.settled && e.txSignature, "journal entry missing or not settled");
    });

    // ---------------------------------------------------------------- a third-party dApp
    const page = await ctx.newPage();
    await page.goto(DAPP);
    await page.waitForFunction(() => (window as any).dapp?.wallets().some((w: any) => w.name === "Lean Key"), null, { timeout: 15_000 });

    await check("Wallet Standard: the dApp finds Lean Key with the solana: and twokey: features", async () => {
      const ws = await page.evaluate(() => (window as any).dapp.wallets());
      const t = ws.find((w: any) => w.name === "Lean Key");
      for (const f of ["standard:connect", "standard:events", "solana:signTransaction", "solana:signAndSendTransaction", "solana:signMessage", "twokey:signIntent", "twokey:openVault", "twokey:checkVaults"])
        assert(t.features.includes(f), `missing ${f}`);
      assert(t.chains.includes("solana:localnet"), "no localnet chain");
      return `${t.features.length} features`;
    });

    await check("a request before connecting is refused", async () => {
      const err = await page.evaluate(() => (window as any).dapp.signMessage("x").then(() => "", (e: Error) => e.message));
      assert(/not connected|Cannot read/.test(err), `unexpected: ${err}`);
    });

    await check("connect: rejected in the approval window, the dApp gets an error", async () => {
      const err = await withApproval(ctx, () => page.evaluate(() => (window as any).dapp.connect().then(() => "", (e: Error) => e.message)), "reject");
      assert(err.includes("rejected"), `unexpected: ${err}`);
    });

    await check("connect: approved, the dApp sees the hot account", async () => {
      const accounts = await withApproval(ctx, () => page.evaluate(() => (window as any).dapp.connect()), "approve", "approve-connect");
      assert(accounts[0] === hot, `accounts ${accounts}`);
      const sites = await bg<{ origin: string }[]>(manage, "sites");
      assert(sites.some((s) => s.origin === DAPP), "site grant missing");
    });

    await check("signMessage: the signature verifies under the hot account's key", async () => {
      const text = "Sign in to the test dApp. Nonce 8811";
      const r = await withApproval(ctx, () => page.evaluate((t) => (window as any).dapp.signMessage(t), text), "approve", "approve-message");
      const ok = ed25519.verify(Uint8Array.from(atob(r.signature), (c) => c.charCodeAt(0)), new TextEncoder().encode(text), new PublicKey(hot).toBytes());
      assert(ok, "signature does not verify");
    });

    await check("signAndSendTransaction: clear signing shows the transfer, it lands on chain", async () => {
      const to = Keypair.generate().publicKey;
      await withApproval(ctx, () => page.evaluate((t) => (window as any).dapp.transfer(t, 123_456_789), to.toBase58()), "approve", "approve-transaction");
      const bal = await conn.getBalance(to, "confirmed");
      assert(bal === 123_456_789, `recipient has ${bal}`);
    });

    // ---------------------------------------------------------------- external owner
    let extVault = "";
    let ownerAddr = "";
    await check("external owner: the dApp's wallet opens a vault, the extension gives only key #0's hash", async () => {
      ownerAddr = await page.evaluate(() => (window as any).dapp.newOwner());
      await airdrop(new PublicKey(ownerAddr), 3);
      const r = await withApproval(ctx, () => page.evaluate(() => (window as any).dapp.openVault("0")), "approve", "approve-open-vault");
      extVault = r.vault;
      const v = await getVault(conn, programId, new PublicKey(extVault));
      assert(v && v.state.owner.toBase58() === ownerAddr && v.state.keyIndex === 0n, "vault on chain is wrong");
      const s = await bg<{ vaults: { address: string; mode: string }[] }>(manage, "state");
      assert(s.vaults.some((x) => x.address === extVault && x.mode === "external"), "extension did not record it as external");
      return `${extVault.slice(0, 4)}…`;
    });

    await check("look-alike vaults: a vault of the same owner opened with another seed is told apart", async () => {
      const fake = await page.evaluate(() => (window as any).dapp.openLookalike("7"));
      const r = await page.evaluate(([a, b]) => (window as any).dapp.checkVaults([a, b]), [extVault, fake]);
      assert(r[extVault] === true, `own vault: ${r[extVault]}`);
      assert(r[fake] === false, `look-alike: ${r[fake]}`);
      const s = await bg<{ vaults: { address: string }[] }>(manage, "state");
      assert(!s.vaults.some((x) => x.address === fake), "the look-alike was added to the vault list");
      return `${fake.slice(0, 4)}… refused`;
    });

    const dest2 = Keypair.generate().publicKey;
    await check("external owner: withdraw 0.25 SOL, both signatures, key #0 → #1", async () => {
      await airdrop(new PublicKey(extVault), 1);
      // the approval window checks the intent against the chain before any key is used
      const r = await withApproval(ctx, () => page.evaluate(([v, d]) => (window as any).dapp.signIntent(v, d, "250000000", true), [extVault, dest2.toBase58()]), "approve", "approve-intent", "Every check except the hash signature passes.");
      assert(r.tx, "not sent");
      const bal = await conn.getBalance(dest2, "confirmed");
      assert(bal === 250_000_000, `destination has ${bal}`);
      const v = await getVault(conn, programId, new PublicKey(extVault));
      assert(v?.state.keyIndex === 1n, `key index ${v?.state.keyIndex}`);
      return `${r.simulatedUnits.toLocaleString("en-US")} CU simulated`;
    });

    await check("journal rule: key #1 signs one intent; a different second intent is refused, the same one is re-signed identically", async () => {
      const a = await withApproval(ctx, () => page.evaluate(([v, d]) => (window as any).dapp.signIntent(v, d, "100000000", false), [extVault, dest2.toBase58()]), "approve");
      const other = await withApproval(ctx, () => page.evaluate(([v, d]) => (window as any).dapp.signIntent(v, d, "200000000", false).then(() => "", (e: Error) => e.message), [extVault, dest2.toBase58()]), "approve");
      assert(other.length > 0, "a second, different intent was signed with the same key");
      const again = await withApproval(ctx, () => page.evaluate(([v, d]) => (window as any).dapp.signIntent(v, d, "100000000", false), [extVault, dest2.toBase58()]), "approve");
      assert(again.signature === a.signature, "the retry produced a different signature");
      const pending = await page.evaluate(([v]) => (window as any).dapp.pendingIntent(v, "1"), [extVault]);
      assert(pending?.amount === "100000000", "pendingIntent does not report it");
      return other.slice(0, 70);
    });

    await check("the popup renders the vault list (360×600)", async () => {
      const popup = await ctx.newPage();
      await popup.setViewportSize({ width: 360, height: 600 });
      await popup.goto(url("popup.html"));
      await popup.getByText("built-in owner").first().waitFor({ timeout: 20_000 });
      await popup.screenshot({ path: join(SCREENS, "popup-paper.png") });
      await popup.evaluate(() => localStorage.setItem("twokey-theme", "vault"));
      await popup.reload();
      await popup.getByText("built-in owner").first().waitFor({ timeout: 20_000 });
      await popup.screenshot({ path: join(SCREENS, "popup-vault.png") });
      await popup.close();
    });

    await check("disconnect revokes the site", async () => {
      await page.evaluate(() => (window as any).dapp.disconnect());
      const sites = await bg<{ origin: string }[]>(manage, "sites");
      assert(!sites.some((s) => s.origin === DAPP), "site still granted");
    });
  } finally {
    await ctx.close();
    server.stop(true);
    spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: LOCALNET_ENV });
  }

  // the store listings use 1280×800 screenshots of these screens
  const STORE = join(EXT, "store/screenshots");
  mkdirSync(STORE, { recursive: true });
  for (const [from, to] of [["vault", "1-vault"], ["withdraw-review", "2-withdraw-review"], ["approve-intent", "3-approve-intent"], ["approve-transaction", "4-clear-signing"], ["onboarding-words", "5-backup"]])
    if (existsSync(join(SCREENS, `${from}.png`))) copyFileSync(join(SCREENS, `${from}.png`), join(STORE, `${to}.png`));

  const passed = checks.filter((c) => c.ok).length;
  writeFileSync(join(import.meta.dir, "e2e-report.json"), JSON.stringify({ ranAt: new Date().toISOString(), browser: "chromium (Playwright)", passed, total: checks.length, checks }, null, 2) + "\n");
  console.log(`\n${passed}/${checks.length} passed`);
  process.exit(passed === checks.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  spawnSync("bun", [join(ROOT, "apps/cli/src/main.ts"), "localnet", "--stop"], { env: LOCALNET_ENV });
  process.exit(1);
});
