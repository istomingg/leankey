#!/usr/bin/env bun
/**
 * The site's /app end to end, on the network the running site uses (devnet by default), with the
 * real Lean Key extension in Chromium: connect, open a vault, deposit, withdraw with both signatures,
 * close. The hot account inside the extension is the owner, funded from a local keypair:
 *
 *   FUNDER=~/.config/solana/id.json bun tests/app-e2e.ts       (site on http://localhost:6100)
 *
 * What is left in the hot account at the end is sent back to the funder. Writes
 * tests/app-e2e-report.json and screenshots in tests/screens/.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getVault, PROGRAM_ID } from "@twokey/core";

declare const chrome: any;
const SITE = process.env.SITE ?? "http://localhost:6100";
const EXT = join(import.meta.dir, "../../extension/.output/chrome-mv3");
const SCREENS = join(import.meta.dir, "screens");
const PASSWORD = "app e2e password";
const FUNDER = (process.env.FUNDER ?? "~/.config/solana/id.json").replace(/^~/, homedir());

const checks: { name: string; ok: boolean; detail: string; ms: number }[] = [];
const consoleErrors: string[] = [];
let shotPage: Page | null = null;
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
    if (shotPage) {
      const shown = await shotPage.locator('[role="alert"]').allTextContents().catch(() => []);
      if (shown.length) console.log(`        page says: ${shown.join(" | ")}`);
      await shotPage.screenshot({ path: join(SCREENS, `fail-${checks.length}.png`), fullPage: true }).catch(() => {});
    }
    throw e;
  }
}
function assert(c: unknown, msg: string): asserts c {
  if (!c) throw new Error(msg);
}

/** Wait for the next approval window, optionally for a text in it, then approve. */
function approveNext(ctx: BrowserContext, expect?: string, shot?: string): Promise<void> {
  const p = approveNextInner(ctx, expect, shot);
  p.catch(() => {}); // awaited by the caller; never an unhandled rejection when a check fails first
  return p;
}
async function approveNextInner(ctx: BrowserContext, expect?: string, shot?: string) {
  const page = await ctx.waitForEvent("page", { predicate: (p) => p.url().includes("approve.html"), timeout: 60_000 });
  await page.waitForLoadState("domcontentloaded");
  const button = page.getByRole("button", { name: /^(Approve|Connect|Create)$/ });
  await button.waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !document.body.innerText.includes("Decoding and simulating"), null, { timeout: 30_000 });
  if (expect) {
    try {
      await page.getByText(expect).first().waitFor({ timeout: 120_000 });
    } catch (e) {
      const text = (await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600);
      await page.screenshot({ path: join(SCREENS, `approval-timeout-${Date.now()}.png`) }).catch(() => {});
      throw new Error(`approval never showed "${expect}"; it shows: ${text}`);
    }
  }
  if (shot) await page.screenshot({ path: join(SCREENS, `${shot}.png`) });
  await button.click();
}

async function bg<T>(page: Page, type: string, payload: Record<string, unknown> = {}): Promise<T> {
  const r = await page.evaluate(([t, p]) => chrome.runtime.sendMessage({ bg: t, ...(p as object) }), [type, payload] as const);
  if (!r?.ok) throw new Error(r?.error ?? "no answer");
  return r.result as T;
}

async function main() {
  rmSync(SCREENS, { recursive: true, force: true });
  mkdirSync(SCREENS, { recursive: true });
  const stats = await (await fetch(`${SITE}/api/stats`)).json();
  const network: "devnet" | "localnet" | "mainnet" = stats.network;
  if (network === "mainnet") throw new Error("refusing to run against mainnet");
  const programId = new PublicKey(stats.programId ?? PROGRAM_ID[network]);
  // reads go through the site's RPC proxy (cached, retried on 429); only the funding transfer goes direct
  const conn = new Connection(`${SITE}/api/rpc`, "confirmed");
  const direct = new Connection(network === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899", "confirmed");
  const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(FUNDER, "utf8"))));
  console.log(`site ${SITE} on ${network}, program ${programId.toBase58()}`);

  const profile = join(tmpdir(), `twokey-app-e2e-${Date.now()}`);
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    viewport: { width: 1280, height: 860 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let hot = "";
  let manage: Page | null = null;
  try {
    let [sw] = ctx.serviceWorkers();
    sw ??= await ctx.waitForEvent("serviceworker");
    const extId = new URL(sw.url()).host;
    manage = await ctx.newPage();
    await manage.goto(`chrome-extension://${extId}/manage.html`);
    shotPage = manage;

    await check("extension: create a seed with a hot account", async () => {
      await manage!.getByRole("button", { name: "Create", exact: true }).click();
      await manage!.getByText("A hot account in this extension").click();
      await manage!.getByRole("button", { name: "Continue" }).click();
      const cells = await manage!.locator(".grid-cols-3 > div").allTextContents();
      const words = cells.map((c) => c.trim().split(/\s+/)[1]!);
      await manage!.getByLabel("I wrote them down on paper.").check();
      await manage!.getByRole("button", { name: "Continue" }).click();
      const inputs = manage!.locator('input[aria-label^="Word number"]');
      for (let i = 0; i < (await inputs.count()); i++) {
        const pos = Number((await inputs.nth(i).getAttribute("aria-label"))!.replace(/\D/g, ""));
        await inputs.nth(i).fill(words[pos - 1]!);
      }
      await manage!.getByRole("button", { name: "Check" }).click();
      await manage!.getByLabel("Password", { exact: true }).fill(PASSWORD);
      await manage!.getByLabel("Password again").fill(PASSWORD);
      await manage!.getByRole("button", { name: "Create wallet" }).click();
      await manage!.getByRole("button", { name: "Settings" }).waitFor({ timeout: 30_000 });
      const s = await bg<{ hotAddress: string; settings: { network: string } }>(manage!, "state");
      if (s.settings.network !== network) await bg(manage!, "setSettings", { network });
      hot = s.hotAddress;
      return `${hot.slice(0, 4)}… on ${network}`;
    });

    await check(`fund the hot account with 0.03 SOL on ${network}`, async () => {
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: new PublicKey(hot), lamports: 0.03 * LAMPORTS_PER_SOL }));
      const sig = await sendAndConfirmTransaction(direct, tx, [funder], { commitment: "confirmed" });
      return sig.slice(0, 8) + "…";
    });

    const page = await ctx.newPage();
    shotPage = page;
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 400)));
    page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 400)}`));
    await page.goto(`${SITE}/app`, { waitUntil: "domcontentloaded" });

    await check("site: connect Lean Key through the wallet modal", async () => {
      await page.getByRole("button", { name: "Connect a wallet" }).click();
      const approval = approveNext(ctx, undefined, "app-connect");
      await page.getByRole("button", { name: /Lean Key/ }).first().click();
      await approval;
      await page.getByText("Your vaults").waitFor({ timeout: 30_000 });
      await page.getByText(`owner ${hot}`).waitFor();
      await page.screenshot({ path: join(SCREENS, "app-empty.png") });
    });

    let vault = "";
    await check("site: open a vault (Lean Key gives key #0's hash, the hot account signs InitVault)", async () => {
      const a1 = approveNext(ctx, undefined, "app-approve-open");
      await page.getByRole("button", { name: "Open a new vault" }).click();
      await a1;
      await approveNext(ctx);
      await page.getByText(/Vault opened in slot/).waitFor({ timeout: 90_000 });
      await page.getByText("Vault #0").first().waitFor({ timeout: 30_000 });
      vault = ((await page.locator("main code").first().textContent()) ?? "").trim();
      const v = await getVault(conn, programId, new PublicKey(vault));
      assert(v && v.state.owner.toBase58() === hot && v.state.keyIndex === 0n, "vault on chain is wrong");
      return `${vault.slice(0, 4)}…`;
    });

    await check("site: deposit 0.01 SOL", async () => {
      await page.getByRole("tab", { name: "deposit" }).click();
      await page.getByPlaceholder("0.0").fill("0.01");
      const a = approveNext(ctx);
      await page.getByRole("button", { name: "Deposit", exact: true }).click();
      await a;
      await page.getByText(/Deposited in slot/).waitFor({ timeout: 90_000 });
      const v = await getVault(conn, programId, new PublicKey(vault));
      assert(v && v.available >= 10_000_000n, `available ${v?.available}`);
      return `${Number(v.lamports) / 1e9} SOL in the vault`;
    });

    const dest = Keypair.generate().publicKey;
    await check("site: withdraw 0.004 SOL with both signatures, key #0 → #1", async () => {
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByRole("tab", { name: "withdraw" }).waitFor({ timeout: 30_000 });
      await page.getByRole("tab", { name: "withdraw" }).click();
      await page.getByPlaceholder("0.0").fill("0.004");
      await page.locator("input.mono").last().fill(dest.toBase58());
      await page.getByRole("button", { name: "Review" }).click();
      await page.getByText("Review · what both keys will sign").waitFor();
      await page.screenshot({ path: join(SCREENS, "app-review.png") });
      const intent = approveNext(ctx, "Every check except the hash signature passes.", "app-approve-intent");
      await page.getByRole("button", { name: "Sign with both keys" }).click();
      await intent;
      await approveNext(ctx, undefined, "app-approve-tx");
      await page.getByText(/^Sent/).waitFor({ timeout: 120_000 });
      await page.screenshot({ path: join(SCREENS, "app-sent.png") });
      const v = await getVault(conn, programId, new PublicKey(vault));
      const bal = await conn.getBalance(dest, "confirmed");
      assert(v?.state.keyIndex === 1n, `key index ${v?.state.keyIndex}`);
      assert(bal === 4_000_000, `destination has ${bal}`);
      const line = (await page.getByText(/^Sent/).first().textContent()) ?? "";
      return line.replace(/\s+/g, " ").slice(0, 90);
    });

    await check("site: the vault list marks the vault as holding this seed's key", async () => {
      await page.getByRole("button", { name: "← All vaults" }).click();
      await page.getByText("your key").first().waitFor({ timeout: 30_000 });
      await page.screenshot({ path: join(SCREENS, "app-list.png") });
    });

    await check("site: close the vault, the rest goes back to the owner, key #1 → #2", async () => {
      await page.getByRole("button", { name: "Open", exact: true }).first().click();
      await page.getByRole("tab", { name: "close" }).click();
      await page.getByLabel("I understand the vault cannot be reopened.").check();
      const a = approveNext(ctx, "Every check except the hash signature passes.");
      await page.getByRole("button", { name: /^Close and send/ }).click();
      await a;
      await approveNext(ctx);
      await page.getByText(/^Vault closed/).waitFor({ timeout: 120_000 });
      const v = await getVault(conn, programId, new PublicKey(vault));
      assert(v?.state.closed && v.state.keyIndex === 2n, `closed ${v?.state.closed}, key ${v?.state.keyIndex}`);
      return `tombstone ${Number(v.lamports) / 1e9} SOL`;
    });
  } finally {
    // send what is left in the hot account back to the funder
    if (manage && hot) {
      try {
        const left = await conn.getBalance(new PublicKey(hot), "confirmed");
        if (left > 10_000) {
          await bg(manage, "hotSend", { network, to: funder.publicKey.toBase58(), amount: String(left - 5_000) });
          console.log(`  returned ${(left - 5_000) / 1e9} SOL to the funder`);
        }
      } catch (e) {
        console.log(`  could not return the hot account's SOL: ${e instanceof Error ? e.message : e}`);
      }
    }
    await ctx.close();
    rmSync(profile, { recursive: true, force: true });
    if (consoleErrors.length) console.log(`  console errors on the site:\n    ${[...new Set(consoleErrors)].join("\n    ")}`);
    const passed = checks.filter((c) => c.ok).length;
    writeFileSync(join(import.meta.dir, "app-e2e-report.json"), JSON.stringify({ ranAt: new Date().toISOString(), site: SITE, network, browser: "Chromium (Playwright) + Lean Key extension", passed, total: checks.length, checks }, null, 2) + "\n");
    console.log(`\n${passed}/${checks.length} passed`);
  }
}

main().catch(() => process.exit(1));
