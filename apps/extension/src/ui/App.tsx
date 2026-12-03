/** The extension: popup (360×600) and the full tab share these screens. */
import { useEffect, useMemo, useState } from "react";
import { browser } from "wxt/browser";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  Action,
  ACTION_NAME,
  PROGRAM_ID,
  decodeIntent,
  formatUnits,
  fromHex,
  getVault,
  isWord,
  parseUnits,
  quizPositions,
  tokenHoldings,
  vaultHistory,
  type HistoryEntry,
  type JournalEntry,
  type Network,
  rpcConnection,
} from "@twokey/core";
import type { SiteGrant, State, VaultRecord } from "../lib/types";
import { Address, bg, Button, Card, ErrorText, Input, Label, Microtext, NetworkBadge, QR, Rosette, useAsync } from "./kit";

const SITE_URL = (import.meta.env.WXT_SITE_URL as string | undefined) ?? "http://localhost:6100";

type Screen =
  | { s: "home" }
  | { s: "vault"; address: string }
  | { s: "withdraw"; address: string; action?: Action; mint?: string }
  | { s: "hot" }
  | { s: "hotSend" }
  | { s: "sites" }
  | { s: "settings" };

const sol = (l: bigint | string | number) => `${formatUnits(BigInt(l), 9)} SOL`;

async function conn(network: Network) {
  return rpcConnection(await bg<string>("rpcFor", { network }));
}

export function App(p: { mode: "popup" | "tab" }) {
  const [state, setState] = useState<State | null>(null);
  const [screen, setScreen] = useState<Screen>({ s: "home" });
  const refresh = () => bg<State>("state").then(setState);
  useEffect(() => {
    refresh();
  }, []);
  if (!state) return <Shell mode={p.mode}><div className="p-6 text-sm text-muted">Loading…</div></Shell>;
  if (!state.initialized) {
    return <Shell mode={p.mode}>{p.mode === "tab" ? <Onboard onDone={refresh} /> : <Welcome />}</Shell>;
  }
  if (!state.unlocked) return <Shell mode={p.mode}><Unlock onDone={refresh} /></Shell>;
  const go = (s: Screen) => setScreen(s);
  return (
    <Shell mode={p.mode}>
      <Header state={state} go={go} onLock={async () => (await bg("lock"), refresh())} />
      <div className="flex-1 overflow-y-auto px-4 pb-5">
        {screen.s === "home" && <Home state={state} go={go} refresh={refresh} />}
        {screen.s === "vault" && <VaultDetail state={state} address={screen.address} go={go} />}
        {screen.s === "withdraw" && <Withdraw state={state} address={screen.address} action={screen.action} mint={screen.mint} go={go} />}
        {screen.s === "hot" && <Hot state={state} go={go} />}
        {screen.s === "hotSend" && <HotSend state={state} go={go} />}
        {screen.s === "sites" && <Sites go={go} />}
        {screen.s === "settings" && <SettingsScreen state={state} go={go} refresh={refresh} />}
      </div>
    </Shell>
  );
}

function Shell(p: { mode: "popup" | "tab"; children: React.ReactNode }) {
  return (
    <div className={p.mode === "popup" ? "flex h-[600px] w-[360px] flex-col bg-bg" : "mx-auto flex min-h-screen max-w-[560px] flex-col bg-bg py-6"}>
      {p.children}
    </div>
  );
}

function Header(p: { state: State; go: (s: Screen) => void; onLock: () => void }) {
  const toggleTheme = () => {
    const cur = document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "vault" : "paper");
    const next = cur === "vault" ? "paper" : "vault";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("twokey-theme", next);
  };
  return (
    <div className="shrink-0 border-b border-line px-4 pt-3 pb-2">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => p.go({ s: "home" })} className="flex shrink-0 items-center gap-2" aria-label="Home">
          <Rosette size={26} />
          <span className="display whitespace-nowrap text-[17px]">Lean Key</span>
        </button>
        <NetworkBadge network={p.state.settings.network} />
        <div className="ml-auto flex items-center [&>button]:px-1.5">
          <button type="button" onClick={toggleTheme} aria-label="Theme" title="Theme" className="flex size-8 items-center justify-center rounded-[10px] text-muted transition-colors hover:text-ink">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" /></svg>
          </button>
          <Button kind="ghost" small onClick={() => p.go({ s: "settings" })}>Settings</Button>
          <Button kind="ghost" small onClick={p.onLock}>Lock</Button>
        </div>
      </div>
      <div className="mt-2"><Microtext /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ welcome, onboarding, unlock */

function Welcome() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
      <Rosette size={150} />
      <div>
        <h1 className="display text-[28px] leading-tight">Two keys.<br />One vault.<br />Nothing to steal.</h1>
        <p className="mt-3 text-[13px] text-muted">Every withdrawal needs your wallet's signature and a one-time post-quantum hash signature that only this extension can make.</p>
      </div>
      <Button full onClick={() => browser.tabs.create({ url: browser.runtime.getURL("/manage.html") })}>Set up Lean Key</Button>
    </div>
  );
}

function Onboard(p: { onDone: () => void }) {
  const [step, setStep] = useState<"choose" | "hot" | "backup" | "verify" | "password">("choose");
  const [restore, setRestore] = useState(false);
  const [words, setWords] = useState<string[]>([]);
  const [restoreText, setRestoreText] = useState("");
  const [hot, setHot] = useState<"none" | "new" | "import">("none");
  const [hotSecret, setHotSecret] = useState("");
  const [wrote, setWrote] = useState(false);
  const [quiz] = useState(() => quizPositions());
  const [answers, setAnswers] = useState(["", "", ""]);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const steps = restore ? ["Restore", "Owner", "Password"] : ["Create", "Owner", "Back up", "Verify", "Password"];
  const idx = { choose: 0, hot: 1, backup: 2, verify: 3, password: restore ? 2 : 4 }[step];

  return (
    <div className="px-6">
      <div className="flex items-center gap-3">
        <Rosette size={44} />
        <div>
          <div className="display text-2xl">Set up Lean Key</div>
          <div className="mono text-[11px] text-muted">{steps.map((s, i) => (i === idx ? `[${s}]` : s)).join("  ·  ")}</div>
        </div>
      </div>
      <div className="mt-6 space-y-4">
        {step === "choose" && (
          <>
            <p className="text-sm text-muted">Lean Key keeps the post-quantum half of your vaults: a 24-word seed for one-time hash signatures. Your wallet (Phantom, Solflare, Backpack, a Ledger) stays the other half.</p>
            <Card className="p-4">
              <div className="font-medium">Create a new seed</div>
              <p className="mt-1 text-[13px] text-muted">24 new words. You will write them on paper and prove it.</p>
              <div className="mt-3"><Button onClick={async () => { setRestore(false); setWords(await bg<string[]>("newWords")); setStep("hot"); }}>Create</Button></div>
            </Card>
            <Card className="p-4">
              <div className="font-medium">Restore from 24 words</div>
              <p className="mt-2 rounded-[10px] border border-danger/40 p-2.5 text-[12px] leading-snug text-danger">
                One device only. Each copy of these words keeps its own journal of what each one-time key signed. If another device still uses them, the two can sign different intents with the same key, and two signatures of one key can be enough to forge a third. Restore here only if the old device is gone or wiped, or will never sign again.
              </p>
              <textarea
                aria-label="Your 24 words"
                value={restoreText}
                onChange={(e) => setRestoreText(e.target.value)}
                rows={3}
                spellCheck={false}
                className="mono mt-3 w-full rounded-[10px] border border-line bg-bg p-3 text-[13px] outline-none focus:border-key-a"
                placeholder="word1 word2 … word24"
              />
              <ErrorText error={error} />
              <div className="mt-3">
                <Button kind="secondary" onClick={() => {
                  const w = restoreText.trim().toLowerCase().split(/\s+/);
                  if (w.length !== 24 || !w.every(isWord)) return setError("Enter exactly 24 words from the BIP-39 English list.");
                  setError(null); setRestore(true); setWords(w); setStep("hot");
                }}>Restore</Button>
              </div>
            </Card>
          </>
        )}
        {step === "hot" && (
          <>
            <p className="text-sm text-muted">Who signs with Ed25519, the classical key of each vault?</p>
            {([
              ["none", "My wallet (recommended)", "Phantom, Solflare, Backpack or a Ledger is the owner. Each withdrawal needs that wallet and this extension: two apps, or two devices."],
              ["new", "A hot account in this extension", "Both keys live here. Still quantum-safe, simpler, but a compromise of this browser profile exposes both."],
              ["import", "Import a secret key", "Use an existing Solana secret key as the hot account."],
            ] as const).map(([k, t, d]) => (
              <label key={k} className={`block cursor-pointer rounded-[12px] border p-4 ${hot === k ? "border-key-a" : "border-line"} bg-surface`}>
                <div className="flex items-center gap-2">
                  <input type="radio" name="hot" checked={hot === k} onChange={() => setHot(k)} />
                  <span className="font-medium">{t}</span>
                </div>
                <p className="mt-1 pl-5 text-[13px] text-muted">{d}</p>
              </label>
            ))}
            {hot === "import" && <Input mono value={hotSecret} onChange={setHotSecret} placeholder="base58 secret key or [1,2,…]" ariaLabel="Secret key" />}
            <div className="flex gap-2">
              <Button kind="secondary" onClick={() => setStep("choose")}>Back</Button>
              <Button onClick={() => setStep(restore ? "password" : "backup")}>Continue</Button>
            </div>
          </>
        )}
        {step === "backup" && (
          <>
            <p className="text-sm text-muted">Write these 24 words on paper, in order. They are the only backup of the post-quantum key. Anyone with them <em className="not-italic font-medium text-ink">and</em> your wallet can withdraw; with only one of the two, nobody can.</p>
            <Card tone="b" className="grid grid-cols-3 gap-x-4 gap-y-2 p-4">
              {words.map((w, i) => (
                <div key={i} className="mono text-[13px]"><span className="text-muted">{String(i + 1).padStart(2, "0")}</span> {w}</div>
              ))}
            </Card>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={wrote} onChange={(e) => setWrote(e.target.checked)} /> I wrote them down on paper.</label>
            <div className="flex gap-2">
              <Button kind="secondary" onClick={() => setStep("hot")}>Back</Button>
              <Button disabled={!wrote} onClick={() => setStep("verify")}>Continue</Button>
            </div>
          </>
        )}
        {step === "verify" && (
          <>
            <p className="text-sm text-muted">Prove the backup: enter three of the words.</p>
            {quiz.map((pos, i) => (
              <div key={pos}>
                <Label>Word #{pos + 1}</Label>
                <Input mono value={answers[i]!} onChange={(v) => setAnswers((a) => a.map((x, j) => (j === i ? v : x)))} ariaLabel={`Word number ${pos + 1}`} />
              </div>
            ))}
            <ErrorText error={error} />
            <div className="flex gap-2">
              <Button kind="secondary" onClick={() => setStep("backup")}>Show words again</Button>
              <Button onClick={() => {
                if (quiz.every((pos, i) => answers[i]!.trim().toLowerCase() === words[pos])) { setError(null); setStep("password"); }
                else setError("One of the words does not match. Check your paper.");
              }}>Check</Button>
            </div>
          </>
        )}
        {step === "password" && (
          <>
            <p className="text-sm text-muted">A password encrypts the seed on this device (scrypt, AES-256-GCM). Lean Key locks itself after 15 minutes.</p>
            <div><Label>Password (8+ characters)</Label><Input type="password" value={pw} onChange={setPw} ariaLabel="Password" /></div>
            <div><Label>Again</Label><Input type="password" value={pw2} onChange={setPw2} ariaLabel="Password again" /></div>
            <ErrorText error={error} />
            <Button full disabled={busy} onClick={async () => {
              if (pw.length < 8) return setError("Use at least 8 characters.");
              if (pw !== pw2) return setError("The passwords differ.");
              setBusy(true);
              try {
                await bg("create", { words, password: pw, hot, hotSecret });
                await bg("markBackupVerified");
                p.onDone();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}>{busy ? "Encrypting…" : "Create wallet"}</Button>
          </>
        )}
      </div>
    </div>
  );
}

function Unlock(p: { onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await bg("unlock", { password: pw });
      p.onDone();
    } catch {
      setError("Wrong password.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="flex flex-1 flex-col items-center justify-center gap-4 px-6" onSubmit={(e) => (e.preventDefault(), submit())}>
      <Rosette size={120} />
      <div className="display text-2xl">Unlock Lean Key</div>
      <Input type="password" value={pw} onChange={setPw} autoFocus ariaLabel="Password" placeholder="Password" />
      <ErrorText error={error} />
      <Button full type="submit" disabled={busy}>{busy ? "Unlocking…" : "Unlock"}</Button>
    </form>
  );
}

/* ------------------------------------------------------------------ home */

function Home(p: { state: State; go: (s: Screen) => void; refresh: () => void }) {
  const net = p.state.settings.network;
  const deployed = !!PROGRAM_ID[net];
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const info = useAsync(async () => {
    if (!deployed) return {};
    const c = await conn(net);
    const out: Record<string, { lamports: string; keyIndex: string; closed: boolean } | null> = {};
    for (const v of p.state.vaults) {
      const g = await getVault(c, new PublicKey(PROGRAM_ID[net]), new PublicKey(v.address));
      out[v.address] = g ? { lamports: g.lamports.toString(), keyIndex: g.state.keyIndex.toString(), closed: g.state.closed } : null;
    }
    return out;
  }, [net, p.state.vaults.length]);
  return (
    <div className="space-y-3 pt-3">
      {!p.state.backupVerified && (
        <Card tone="danger" className="p-3 text-[13px]">Your 24 words are not verified yet. Settings → Show backup words.</Card>
      )}
      <div className="flex gap-2">
        <button type="button" className="mono flex-1 rounded-[10px] border border-key-a/50 py-2 text-[12px] text-key-a">Vaults</button>
        {p.state.hotAddress && <button type="button" onClick={() => p.go({ s: "hot" })} className="mono flex-1 rounded-[10px] border border-line py-2 text-[12px] text-muted hover:text-ink">Hot account</button>}
        <button type="button" onClick={() => p.go({ s: "sites" })} className="mono flex-1 rounded-[10px] border border-line py-2 text-[12px] text-muted hover:text-ink">Sites</button>
      </div>
      {!deployed && <Card className="p-3 text-[13px] text-muted">Lean Key is not deployed on {net} yet. Switch the network in Settings.</Card>}
      {p.state.vaults.length === 0 && deployed && (
        <Card className="p-4 text-[13px] text-muted">No vaults on {net} yet.</Card>
      )}
      {p.state.vaults.map((v) => {
        const i = info.data?.[v.address];
        return (
          <button key={v.address} type="button" onClick={() => p.go({ s: "vault", address: v.address })} className="block w-full rounded-[12px] border border-line bg-surface p-3 text-left hover:border-key-a/60">
            <div className="flex items-center justify-between">
              <span className="mono text-[12px]">{v.address.slice(0, 4)} {v.address.slice(4, 8)} … {v.address.slice(-4)}</span>
              <span className={`mono text-[10px] uppercase tracking-wider ${v.mode === "external" ? "text-key-a" : "text-key-b"}`}>{v.mode === "external" ? "external owner" : "built-in owner"}</span>
            </div>
            <div className="mt-2 flex items-end justify-between">
              <span className="display text-xl">{i ? sol(i.lamports) : info.loading ? "…" : "not found"}</span>
              <span className="mono text-[11px] text-muted">{i ? `key #${i.keyIndex}${i.closed ? " · closed" : ""}` : ""}</span>
            </div>
          </button>
        );
      })}
      <ErrorText error={error ?? info.error} />
      {msg && <div className="mono text-[12px] text-key-b">{msg}</div>}
      {deployed && (
        <div className="space-y-2 pt-1">
          {p.state.hotAddress ? (
            <div className="flex gap-2">
              <Button full disabled={busy} onClick={async () => {
                setBusy(true); setError(null);
                try {
                  const r = await bg<{ vault: string; slot: number; computeUnits: number }>("openVaultBuiltin", { network: net });
                  setMsg(`opened ${r.vault.slice(0, 4)}… (slot ${r.slot}, ${r.computeUnits.toLocaleString("en-US")} CU)`);
                  p.refresh();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
              }}>{busy ? "Opening…" : "Open a vault"}</Button>
              <Button kind="secondary" onClick={async () => {
                setError(null);
                try {
                  const r = await bg<{ added: number; skipped: number }>("syncVaults", { network: net });
                  setMsg(r.skipped ? `${r.skipped} vault${r.skipped > 1 ? "s" : ""} of this owner hold another seed's key: not added. Do not deposit into them.` : `${r.added} vault${r.added === 1 ? "" : "s"} found`);
                  p.refresh();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
              }}>Sync</Button>
            </div>
          ) : (
            <p className="text-[13px] text-muted">Your vault's owner is your wallet. Open a vault on <a className="text-key-a underline underline-offset-4" href={`${SITE_URL}/app`} target="_blank" rel="noreferrer">the Lean Key app</a>: your wallet signs it, this extension adds the post-quantum key.</p>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ vault */

function VaultDetail(p: { state: State; address: string; go: (s: Screen) => void }) {
  const net = p.state.settings.network;
  const rec = p.state.vaults.find((v) => v.address === p.address);
  const data = useAsync(async () => {
    const c = await conn(net);
    const pid = new PublicKey(PROGRAM_ID[net]);
    const v = await getVault(c, pid, new PublicKey(p.address));
    const history = await vaultHistory(c, pid, new PublicKey(p.address), 15).catch(() => [] as HistoryEntry[]);
    const journal = await bg<JournalEntry[]>("journal");
    return { v, history, journal };
  }, [p.address, net]);
  const v = data.data?.v;
  const pending = v && data.data?.journal.find((e) => e.vault === p.address && e.keyIndex === v.state.keyIndex.toString() && !e.settled);
  const pendingIntent = pending ? decodeIntent(fromHex(pending.intentHex)) : null;
  return (
    <div className="space-y-3 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "home" })}>← Vaults</Button>
      <Card className="p-4">
        <Label>Vault {rec ? `#${rec.vaultId}` : ""}</Label>
        <Address value={p.address} full />
        <div className="mt-3 flex items-end justify-between">
          <div>
            <div className="display text-[28px] leading-none">{v ? sol(v.lamports) : data.loading ? "…" : "—"}</div>
            {v && <div className="mt-1 text-[12px] text-muted">{sol(v.available)} withdrawable · {sol(v.rentMin)} stays as rent</div>}
          </div>
          {v && <div className="text-right"><div className="mono text-[11px] text-muted">one-time key</div><div className="display text-xl text-key-b">#{v.state.keyIndex.toString()}</div></div>}
        </div>
        {v?.state.closed && <div className="mt-2 text-[12px] text-muted">Closed. The address stays as a tombstone; tokens left in it can still be withdrawn.</div>}
      </Card>
      <ErrorText error={data.error} />
      {pendingIntent && (
        <Card tone="danger" className="p-3 text-[13px]">
          <div className="font-medium">Pending intent for key #{pending!.keyIndex}</div>
          <p className="mt-1 text-muted">{ACTION_NAME[pendingIntent.action]} · {pendingIntent.amount.toString()} → {pendingIntent.destination.toBase58().slice(0, 8)}…. This key can only sign this intent. Retry sends exactly it.</p>
          {rec?.mode === "builtin" && (
            <div className="mt-2"><Button small onClick={() => p.go({ s: "withdraw", address: p.address, action: pendingIntent.action, mint: pendingIntent.asset?.toBase58() })}>Retry</Button></div>
          )}
        </Card>
      )}
      {v && v.tokens.length > 0 && (
        <Card className="divide-y divide-line">
          {v.tokens.map((t) => (
            <div key={t.account.toBase58()} className="flex items-center justify-between p-3">
              <div>
                <div className="text-sm">{formatUnits(t.amount, t.decimals)}</div>
                <div className="mono text-[11px] text-muted">mint {t.mint.toBase58().slice(0, 4)}…{t.mint.toBase58().slice(-4)}{t.tokenProgram.toBase58().startsWith("Tokenz") ? " · Token-2022" : ""}</div>
              </div>
              {rec?.mode === "builtin" && !pendingIntent && (
                t.amount > 0n
                  ? <Button small kind="secondary" onClick={() => p.go({ s: "withdraw", address: p.address, action: Action.WithdrawToken, mint: t.mint.toBase58() })}>Withdraw</Button>
                  : <Button small kind="secondary" onClick={() => p.go({ s: "withdraw", address: p.address, action: Action.CloseTokenAccount, mint: t.mint.toBase58() })}>Close account</Button>
              )}
            </div>
          ))}
        </Card>
      )}
      <Card className="flex items-center gap-4 p-4">
        <QR value={p.address} size={104} />
        <p className="text-[12px] text-muted">Deposit: send SOL or tokens to this address from any wallet. Only Lean Key instructions with both signatures can move them out.</p>
      </Card>
      {rec?.mode === "builtin" && v && !v.state.closed && !pendingIntent && (
        <div className="flex gap-2">
          <Button full onClick={() => p.go({ s: "withdraw", address: p.address, action: Action.WithdrawSol })}>Withdraw SOL</Button>
          <Button kind="danger" onClick={() => p.go({ s: "withdraw", address: p.address, action: Action.CloseVault })}>Close</Button>
        </div>
      )}
      {rec?.mode === "external" && (
        <p className="text-[12px] text-muted">The owner is an external wallet. Withdraw on <a className="text-key-a underline underline-offset-4" href={`${SITE_URL}/app`} target="_blank" rel="noreferrer">the Lean Key app</a>; this extension adds the hash signature when you approve.</p>
      )}
      <div>
        <Label>History</Label>
        {data.data?.history.length === 0 && <div className="text-[13px] text-muted">Nothing yet.</div>}
        <div className="space-y-1">
          {data.data?.history.map((h) => (
            <div key={h.signature + h.kind} className="flex items-center justify-between border-b border-line py-1.5 text-[12px]">
              <span className={h.kind === "refused" ? "text-danger" : ""}>{historyText(h)}</span>
              <span className="mono text-muted">{h.slot}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function historyText(h: HistoryEntry) {
  const amt = h.mint ? formatUnits(h.amount ?? 0n, h.decimals ?? 0) : sol(h.amount ?? 0n);
  switch (h.kind) {
    case "opened": return "Opened";
    case "deposit": return `Deposit ${amt}`;
    case "withdraw-sol": return `Sent ${amt} · key #${h.keyIndex} → #${(h.keyIndex ?? 0n) + 1n}`;
    case "withdraw-token": return `Sent ${amt} tokens · key #${h.keyIndex} → #${(h.keyIndex ?? 0n) + 1n}`;
    case "close-token-account": return "Closed a token account";
    case "close-vault": return `Closed, swept ${amt}`;
    case "refused": return `Refused: ${h.error?.split(":")[0]}`;
    default: return "Other";
  }
}

/* ------------------------------------------------------------------ withdraw (built-in owner) */

function Withdraw(p: { state: State; address: string; action?: Action; mint?: string; go: (s: Screen) => void }) {
  const net = p.state.settings.network;
  const action = p.action ?? Action.WithdrawSol;
  const [step, setStep] = useState<"form" | "review" | "status">("form");
  const [amount, setAmount] = useState("");
  const [dest, setDest] = useState(p.state.hotAddress ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ signature: string; slot: number; computeUnits: number; keyFrom: string; keyTo: string } | null>(null);
  const data = useAsync(async () => {
    const c = await conn(net);
    const v = await getVault(c, new PublicKey(PROGRAM_ID[net]), new PublicKey(p.address));
    const journal = await bg<JournalEntry[]>("journal");
    return { v, journal };
  }, [p.address]);
  const v = data.data?.v;
  const token = v?.tokens.find((t) => t.mint.toBase58() === p.mint);
  const decimals = action === Action.WithdrawSol ? 9 : token?.decimals ?? 0;
  const pending = v && data.data?.journal.find((e) => e.vault === p.address && e.keyIndex === v.state.keyIndex.toString() && !e.settled);
  useEffect(() => {
    if (!pending) return;
    const i = decodeIntent(fromHex(pending.intentHex));
    setAmount(formatUnits(i.amount, decimals).replace(/,/g, ""));
    if (i.action !== Action.WithdrawToken) setDest(i.destination.toBase58());
  }, [pending?.intentHex, decimals]);
  const needsAmount = action === Action.WithdrawSol || action === Action.WithdrawToken;
  const title = { [Action.WithdrawSol]: "Withdraw SOL", [Action.WithdrawToken]: "Withdraw tokens", [Action.CloseTokenAccount]: "Close a token account", [Action.CloseVault]: "Close the vault" }[action];
  const base = useMemo(() => {
    try {
      return needsAmount ? parseUnits(amount, decimals) : 0n;
    } catch {
      return null;
    }
  }, [amount, decimals, needsAmount]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const pendingIntent = pending ? decodeIntent(fromHex(pending.intentHex)) : null;
      const r = await bg<{ signature: string; slot: number; computeUnits: number; keyFrom: string; keyTo: string }>("withdrawBuiltin", {
        network: net, vault: p.address, action, mint: p.mint ?? null, amount: String(base ?? 0n), destination: dest,
        destinationTokenAccount: pendingIntent && action === Action.WithdrawToken ? pendingIntent.destination.toBase58() : undefined,
        keyIndex: v!.state.keyIndex.toString(),
      });
      setResult(r);
      setStep("status");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "vault", address: p.address })}>← Vault</Button>
      <div className="display text-xl">{title}</div>
      {step === "form" && (
        <>
          {pending && <Card tone="danger" className="p-3 text-[12px]">Key #{pending.keyIndex} already signed an intent. Only that intent can be sent; its fields are filled in.</Card>}
          {needsAmount && (
            <div>
              <Label>Amount {action === Action.WithdrawSol ? "(SOL)" : ""}</Label>
              <div className="flex gap-2">
                <Input mono value={amount} onChange={setAmount} placeholder="0.0" ariaLabel="Amount" />
                <Button kind="secondary" small onClick={() => setAmount(formatUnits(action === Action.WithdrawSol ? v?.available ?? 0n : token?.amount ?? 0n, decimals).replace(/,/g, ""))}>Max</Button>
              </div>
              <div className="mt-1 text-[11px] text-muted">{action === Action.WithdrawSol ? `${sol(v?.available ?? 0n)} withdrawable` : `${formatUnits(token?.amount ?? 0n, decimals)} in the vault`}</div>
            </div>
          )}
          <div>
            <Label>{action === Action.WithdrawToken ? "Recipient wallet" : "Destination"}</Label>
            <Input mono value={dest} onChange={setDest} placeholder="Solana address" ariaLabel="Destination" />
          </div>
          <ErrorText error={error} />
          <Button full disabled={!v || (needsAmount && (base === null || base <= 0n))} onClick={() => {
            try { new PublicKey(dest); } catch { return setError("Not a valid Solana address."); }
            setError(null); setStep("review");
          }}>Review</Button>
        </>
      )}
      {step === "review" && v && (
        <>
          <Card tone="b" className="space-y-2 p-4 text-[13px]">
            <Row k="Action" v={ACTION_NAME[action]} />
            <Row k="Asset" v={action === Action.WithdrawSol || action === Action.CloseVault ? "SOL" : `mint ${p.mint}`} mono />
            {needsAmount && <Row k="Amount" v={`${amount} ${action === Action.WithdrawSol ? "SOL" : ""}`} />}
            {action === Action.CloseVault && <Row k="Amount" v={`everything above rent: ${sol(v.available)}`} />}
            <Row k="To" v={dest} mono />
            <Row k="Vault" v={p.address} mono />
            <Row k="One-time key" v={`#${v.state.keyIndex} → #${v.state.keyIndex + 1n}`} />
          </Card>
          <p className="text-[12px] text-muted">Before signing, Lean Key simulates the transaction with a placeholder signature. Only if every other check passes does it use key #{v.state.keyIndex.toString()}, which can then sign nothing but this.</p>
          <ErrorText error={error} />
          <div className="flex gap-2">
            <Button kind="secondary" onClick={() => setStep("form")}>Edit</Button>
            <Button full disabled={busy} onClick={send}>{busy ? "Signing and sending…" : "Sign with both keys and send"}</Button>
          </div>
        </>
      )}
      {step === "status" && result && (
        <Card tone="a" className="space-y-2 p-4 text-[13px]">
          <div className="display text-lg">Sent</div>
          <div className="mono text-[12px]">slot {result.slot.toLocaleString("en-US")} · key #{result.keyFrom} → #{result.keyTo} · {result.computeUnits.toLocaleString("en-US")} CU</div>
          <a className="mono block break-all text-[11px] text-key-a underline underline-offset-4" target="_blank" rel="noreferrer" href={`https://explorer.solana.com/tx/${result.signature}?cluster=${net === "mainnet" ? "mainnet-beta" : net === "localnet" ? "custom&customUrl=http%3A%2F%2F127.0.0.1%3A8899" : net}`}>{result.signature}</a>
          <Button full onClick={() => p.go({ s: "vault", address: p.address })}>Done</Button>
        </Card>
      )}
    </div>
  );
}

function Row(p: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="shrink-0 text-muted">{p.k}</span>
      <span className={`break-all text-right ${p.mono ? "mono text-[11px]" : ""}`}>{p.v}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ hot account */

function Hot(p: { state: State; go: (s: Screen) => void }) {
  const net = p.state.settings.network;
  const addr = p.state.hotAddress!;
  const data = useAsync(async () => {
    const c = await conn(net);
    const [lamports, tokens] = await Promise.all([c.getBalance(new PublicKey(addr), "confirmed"), tokenHoldings(c, new PublicKey(addr))]);
    let usd: number | null = null;
    if (p.state.settings.currency === "USD") {
      try {
        const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd");
        usd = (await r.json()).solana.usd;
      } catch {}
    }
    return { lamports: BigInt(lamports), tokens, usd };
  }, [addr, net]);
  return (
    <div className="space-y-3 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "home" })}>← Vaults</Button>
      <Card className="p-4">
        <Label>Hot account (Ed25519)</Label>
        <Address value={addr} tone="a" full />
        <div className="display mt-3 text-[28px] leading-none">{data.data ? sol(data.data.lamports) : "…"}</div>
        {data.data?.usd != null && <div className="mt-1 text-[12px] text-muted">≈ ${(Number(data.data.lamports) / 1e9 * data.data.usd).toFixed(2)} at ${data.data.usd} per SOL (CoinGecko)</div>}
      </Card>
      {data.data?.tokens.map((t) => (
        <div key={t.account.toBase58()} className="flex justify-between border-b border-line py-1.5 text-[13px]">
          <span>{formatUnits(t.amount, t.decimals)}</span>
          <span className="mono text-[11px] text-muted">{t.mint.toBase58().slice(0, 4)}…{t.mint.toBase58().slice(-4)}</span>
        </div>
      ))}
      <ErrorText error={data.error} />
      <Card className="flex items-center gap-4 p-4">
        <QR value={addr} size={104} />
        <p className="text-[12px] text-muted">Receive: this address. The hot account is a normal wallet; your vaults are where the savings go.</p>
      </Card>
      <Button full onClick={() => p.go({ s: "hotSend" })}>Send</Button>
    </div>
  );
}

function HotSend(p: { state: State; go: (s: Screen) => void }) {
  const net = p.state.settings.network;
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [mint, setMint] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "hot" })}>← Hot account</Button>
      <div className="display text-xl">Send from the hot account</div>
      <div><Label>To</Label><Input mono value={to} onChange={setTo} ariaLabel="Recipient" /></div>
      <div><Label>Amount</Label><Input mono value={amount} onChange={setAmount} ariaLabel="Amount" /></div>
      <div><Label>Token mint (empty for SOL)</Label><Input mono value={mint} onChange={setMint} ariaLabel="Mint" /></div>
      <ErrorText error={error} />
      {done && <div className="mono text-[12px] text-key-b">{done}</div>}
      <Button full disabled={busy} onClick={async () => {
        setBusy(true); setError(null);
        try {
          new PublicKey(to);
          let base: bigint;
          if (mint) {
            const c = await conn(net);
            const info = await c.getParsedAccountInfo(new PublicKey(mint));
            const decimals = (info.value?.data as any)?.parsed?.info?.decimals ?? 0;
            base = parseUnits(amount, decimals);
          } else base = parseUnits(amount, 9);
          const r = await bg<{ slot: number }>("hotSend", { network: net, to, amount: base.toString(), mint: mint || undefined });
          setDone(`sent (slot ${r.slot})`);
        } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Sending…" : "Send"}</Button>
    </div>
  );
}

/* ------------------------------------------------------------------ sites, settings */

function Sites(p: { go: (s: Screen) => void }) {
  const sites = useAsync(() => bg<SiteGrant[]>("sites"), []);
  return (
    <div className="space-y-3 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "home" })}>← Vaults</Button>
      <div className="display text-xl">Connected sites</div>
      {sites.data?.length === 0 && <div className="text-[13px] text-muted">No site is connected.</div>}
      {sites.data?.map((s) => (
        <Card key={s.origin} className="flex items-center justify-between p-3">
          <div>
            <div className="mono text-[12px]">{s.origin}</div>
            <div className="text-[11px] text-muted">since {new Date(s.connectedAt).toLocaleString()}</div>
          </div>
          <Button small kind="danger" onClick={async () => { await bg("revokeSite", { origin: s.origin }); sites.reload(); }}>Revoke</Button>
        </Card>
      ))}
    </div>
  );
}

function SettingsScreen(p: { state: State; go: (s: Screen) => void; refresh: () => void }) {
  const s = p.state.settings;
  const [rpc, setRpc] = useState(s.rpc[s.network] ?? "");
  const [pw, setPw] = useState("");
  const [words, setWords] = useState<string[] | null>(null);
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [resetText, setResetText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const save = async (patch: Partial<typeof s>) => {
    await bg("setSettings", patch);
    p.refresh();
  };
  return (
    <div className="space-y-4 pt-3">
      <Button kind="ghost" small onClick={() => p.go({ s: "home" })}>← Vaults</Button>
      <div className="display text-xl">Settings</div>
      <div>
        <Label>Network</Label>
        <div className="flex gap-2">
          {(["mainnet", "devnet", "localnet"] as const).map((n) => (
            <Button key={n} small kind={s.network === n ? "primary" : "secondary"} onClick={() => save({ network: n })}>{n}{!PROGRAM_ID[n] ? " (not deployed)" : ""}</Button>
          ))}
        </div>
        {s.network === "mainnet" && <p className="mt-2 text-[12px] text-danger">Unaudited beta. Keep at most the recommended limit in a vault.</p>}
      </div>
      <div>
        <Label>Custom RPC for {s.network}</Label>
        <div className="flex gap-2">
          <Input mono value={rpc} onChange={setRpc} placeholder="https://…" ariaLabel="RPC URL" />
          <Button small kind="secondary" onClick={async () => {
            try {
              if (rpc) {
                const origin = new URL(rpc).origin;
                const ok = await browser.permissions.request({ origins: [`${origin}/*`] });
                if (!ok) return setError("Permission to reach that RPC was not given.");
              }
              await save({ rpc: { ...s.rpc, [s.network]: rpc || undefined } });
              setSaved("RPC saved");
            } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          }}>Save</Button>
        </div>
      </div>
      <div>
        <Label>Auto-lock</Label>
        <div className="flex gap-2">
          {[5, 15, 60].map((m) => <Button key={m} small kind={s.autoLockMinutes === m ? "primary" : "secondary"} onClick={() => save({ autoLockMinutes: m })}>{m} min</Button>)}
        </div>
      </div>
      <div>
        <Label>Display currency</Label>
        <div className="flex gap-2">
          <Button small kind={s.currency === "USD" ? "primary" : "secondary"} onClick={() => save({ currency: "USD" })}>USD (CoinGecko)</Button>
          <Button small kind={s.currency === "none" ? "primary" : "secondary"} onClick={() => save({ currency: "none" })}>SOL only</Button>
        </div>
      </div>
      <Card className="space-y-2 p-4">
        <Label>Backup</Label>
        {!words ? (
          <div className="flex gap-2">
            <Input type="password" value={pw} onChange={setPw} placeholder="Password" ariaLabel="Password" />
            <Button small kind="secondary" onClick={async () => {
              try { setWords(await bg<string[]>("revealWords", { password: pw })); setError(null); } catch { setError("Wrong password."); }
            }}>Show words</Button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1">{words.map((w, i) => <div key={i} className="mono text-[12px]"><span className="text-muted">{i + 1}</span> {w}</div>)}</div>
        )}
        <p className="text-[11px] text-muted">One device: keep this seed in one browser profile. Two copies that both sign could sign two intents with one key; the journal of signed intents lives in each copy separately.</p>
      </Card>
      {p.state.hotAddress && (
        <Card className="space-y-2 p-4">
          <Label>Built-in account key</Label>
          <p className="text-[12px] text-muted">The built-in account is the Ed25519 owner of your built-in vaults. It is not part of the 24 words: back it up separately and keep the two backups apart, so that no single one holds both keys.</p>
          {!hotKey ? (
            <div className="flex gap-2">
              <Input type="password" value={pw} onChange={setPw} placeholder="Password" ariaLabel="Password for the built-in key" />
              <Button small kind="secondary" onClick={async () => {
                try { setHotKey((await bg<{ secretKeyBase58: string }>("revealHotKey", { password: pw })).secretKeyBase58); setError(null); } catch { setError("Wrong password."); }
              }}>Show key</Button>
            </div>
          ) : (
            <div className="mono break-all rounded-[8px] border border-line bg-bg p-2 text-[11px]">{hotKey}</div>
          )}
        </Card>
      )}
      <Card tone="danger" className="space-y-2 p-4">
        <Label>Reset</Label>
        <p className="text-[12px] text-muted">Erases the encrypted seed, the journal and the settings from this browser. Without your 24 words, vaults that need this seed can never be withdrawn from.</p>
        <Input value={resetText} onChange={setResetText} placeholder='Type RESET' ariaLabel="Type RESET" />
        <Input type="password" value={pw} onChange={setPw} placeholder="Password" ariaLabel="Password for reset" />
        <Button kind="danger" disabled={resetText !== "RESET"} onClick={async () => {
          try { await bg("reset", { password: pw }); p.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Wrong password."); }
        }}>Reset this wallet</Button>
      </Card>
      <ErrorText error={error} />
      {saved && <div className="mono text-[12px] text-key-b">{saved}</div>}
      <div className="mono text-[11px] text-muted">Lean Key {browser.runtime.getManifest().version} · program {PROGRAM_ID[s.network] || "not deployed"} on {s.network}</div>
    </div>
  );
}

export type { VaultRecord };
