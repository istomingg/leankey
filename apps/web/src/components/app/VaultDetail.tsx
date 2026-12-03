"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import QRCode from "qrcode";
import {
  createAtaIdempotentIx, formatUnits, getMint, getVault, parseUnits, tokenHoldings, transferCheckedIx, vaultHistory,
  type HistoryEntry, type TokenHolding, type VaultView,
} from "@twokey/core";
import { useApp } from "../Providers";
import { Button, CopyButton, ErrorNote } from "../ui";
import { History } from "../History";
import { twokey as tk, type PendingIntent } from "@/lib/wallets";
import { explorerAddress, explorerTx, num, sol } from "@/lib/format";
import { signAndSend, toIx, type Network, type Sent } from "./tx";

const FEE_LAMPORTS = 5_000n;
type Tab = "withdraw" | "deposit" | "close";
type Asset = { kind: "sol" } | { kind: "token"; holding: TokenHolding };

export function VaultDetail(p: { address: string; seedMatch?: boolean | null; onBack: () => void; onChanged: () => void }) {
  const { config, connection, programId, account } = useApp();
  const network = config.network as Network;
  const [v, setV] = useState<VaultView | null>(null);
  const [missing, setMissing] = useState(false);
  const [hist, setHist] = useState<HistoryEntry[] | null>(null);
  const [usd, setUsd] = useState<number | null>(null);
  const [qr, setQr] = useState<string>("");
  const [tab, setTab] = useState<Tab>("withdraw");
  const [error, setError] = useState<string | null>(null);
  const [ownerLamports, setOwnerLamports] = useState<bigint | null>(null);

  const load = useCallback(async () => {
    if (!programId) return;
    try {
      const a = new PublicKey(p.address);
      const view = await getVault(connection, programId, a);
      if (!view) {
        setMissing(true);
        return;
      }
      setV(view);
      if (account) setOwnerLamports(BigInt(await connection.getBalance(new PublicKey(account.address), "confirmed")));
      setHist(await vaultHistory(connection, programId, a, 25));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [programId, p.address, connection, account]);

  useEffect(() => {
    load();
    fetch("/api/price").then((r) => r.json()).then((j) => setUsd(typeof j.usd === "number" ? j.usd : null)).catch(() => {});
    QRCode.toString(p.address, { type: "svg", margin: 1, color: { dark: "#0b1533", light: "#ffffff" }, errorCorrectionLevel: "M" }).then(setQr).catch(() => {});
  }, [load, p.address]);

  const refresh = async () => {
    await load();
    p.onChanged();
  };

  if (missing) return <div><BackLink onBack={p.onBack} /><p className="mt-6 text-[15px] text-muted">There is no Lean Key vault at {p.address} on {network}.</p></div>;
  if (!v) return <div><BackLink onBack={p.onBack} /><p className="mt-6 text-[14px] text-muted">Reading the vault…</p><ErrorNote error={error} /></div>;

  const isOwner = account?.address === v.state.owner.toBase58();
  const limit = BigInt(Math.round((config.mainnetLimitSol ?? 10) * 1e9));
  return (
    <div>
      <BackLink onBack={p.onBack} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <div className="eyebrow">Vault #{v.state.vaultId.toString()} · {network}{v.state.closed ? " · closed" : ""}</div>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="engraved text-[clamp(40px,6vw,64px)] leading-none">{sol(v.lamports, 4)}</span>
            <span className="text-[18px] text-muted">SOL</span>
            {usd !== null && <span className="mono text-[13px] text-muted">≈ ${(Number(v.lamports) / 1e9 * usd).toLocaleString("en-US", { maximumFractionDigits: 2 })} at CoinGecko&apos;s ${usd.toFixed(2)}</span>}
          </div>
          <div className="mono mt-2 text-[12px] text-muted">{sol(v.available, 6)} available · {sol(v.rentMin, 8)} stays as rent</div>
          <div className="mt-5 flex items-center gap-2">
            <code className="mono truncate text-[12.5px]">{p.address}</code>
            <CopyButton text={p.address} />
            <a className="mono draw shrink-0 text-[11px] text-muted hover:text-ink" href={explorerAddress(p.address, network)} target="_blank" rel="noreferrer">explorer ↗</a>
          </div>
          <dl className="mono mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[12px]">
            <dt className="text-muted">owner</dt>
            <dd className="truncate">{v.state.owner.toBase58()}{isOwner && <span className="text-key-a"> · you</span>}</dd>
            <dt className="text-muted">one-time key</dt>
            <dd>#{v.state.keyIndex.toString()} <span className="text-muted">(the next withdrawal uses it, then #{(v.state.keyIndex + 1n).toString()})</span></dd>
          </dl>
          {p.seedMatch === false && (
            <p className="mt-4 rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">
              This vault&apos;s one-time key does not come from your Lean Key seed. Someone with your owner key may have opened it with a seed of their own: whoever holds that seed and the owner key can empty it. Do not deposit.
            </p>
          )}
          {network === "mainnet" && v.lamports > limit && (
            <p className="mt-4 rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">
              This vault holds more than the recommended {config.mainnetLimitSol} SOL. Lean Key is an unaudited beta.
            </p>
          )}
        </div>
        <div className="flex flex-col items-center gap-2">
          <div className="h-[148px] w-[148px] overflow-hidden rounded-[10px] border border-line bg-white p-1" aria-label="QR code of the vault address" role="img" dangerouslySetInnerHTML={{ __html: qr }} />
          <span className="mono text-[10.5px] text-muted">deposit address</span>
        </div>
      </div>

      {v.tokens.length > 0 && (
        <div className="mt-6">
          <div className="eyebrow">Tokens</div>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {v.tokens.map((t) => (
              <li key={t.account.toBase58()} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
                <span className="mono truncate">{t.mint.toBase58()}</span>
                <span className="mono flex shrink-0 items-center gap-3">
                  {formatUnits(t.amount, t.decimals)}{t.tokenProgram.toBase58().startsWith("TokenzQd") ? " · Token-2022" : ""}
                  {isOwner && t.amount === 0n && !v.state.closed && <CloseTokenButton v={v} holding={t} onDone={refresh} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!v.state.closed && (
        <div className="mt-10">
          {isOwner ? <Pending v={v} onDone={refresh} /> : null}
          <div role="tablist" className="flex gap-1 border-b border-line">
            {(["withdraw", "deposit", "close"] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-4 py-2.5 text-[14px] capitalize ${tab === t ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}>
                {t}
              </button>
            ))}
          </div>
          <div className="pt-6">
            {tab === "withdraw" && (isOwner ? <Withdraw v={v} ownerLamports={ownerLamports} onDone={refresh} /> : <NotOwner v={v} />)}
            {tab === "deposit" && <Deposit v={v} onDone={refresh} />}
            {tab === "close" && (isOwner ? <Close v={v} onDone={refresh} /> : <NotOwner v={v} />)}
          </div>
        </div>
      )}

      <div className="mt-12">
        <h3 className="mb-3 text-[18px] font-semibold">History</h3>
        <History entries={hist} network={network} />
      </div>
    </div>
  );
}

function BackLink(p: { onBack: () => void }) {
  return <button onClick={p.onBack} className="draw text-[13px] text-muted hover:text-ink">← All vaults</button>;
}

function NotOwner(p: { v: VaultView }) {
  return <p className="text-[14px] text-muted">Connect the owner wallet ({p.v.state.owner.toBase58().slice(0, 6)}…) to withdraw or close. Anyone can deposit.</p>;
}

/* ---------------------------------------------------------------- the two-signature flow */

interface Plan {
  action: 1 | 2 | 3 | 4;
  asset: Asset;
  amount: bigint;
  destination: string;
  label: string;
}

function useTwoKeySend(v: VaultView, onDone: () => void) {
  const { config, connection, wallet, account, twokey } = useApp();
  const network = config.network as Network;
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<(Sent & { keyFrom: bigint }) | null>(null);
  const run = async (plan: Plan) => {
    if (!wallet || !account || !twokey) return;
    setError(null);
    setDone(null);
    try {
      setStage("Review and approve the intent in Lean Key…");
      const mint = plan.asset.kind === "token" ? plan.asset.holding.mint.toBase58() : null;
      const s = await tk.signIntent(twokey, {
        network, vault: v.address.toBase58(), owner: account.address, keyIndex: v.state.keyIndex.toString(),
        action: plan.action, mint, amount: plan.amount.toString(), destination: plan.destination,
      });
      const sent = await signAndSend(connection, wallet, account, network, s.instructions.map(toIx), (st) =>
        setStage(st === "signing" ? `Hash signature made. Now sign with ${wallet.name}…` : st === "sending" ? "Sending…" : "Waiting for confirmation…"),
      );
      setDone({ ...sent, keyFrom: v.state.keyIndex });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStage(null);
    }
  };
  return { run, stage, error, done, network, hasTwokey: !!twokey };
}

function Result(p: { done: (Sent & { keyFrom: bigint }) | null; network: string; what: string }) {
  if (!p.done) return null;
  return (
    <div className="mt-5 rounded-[10px] border border-key-b/40 px-4 py-3 text-[14px]">
      <span className="text-key-b">{p.what}</span> in slot {num(p.done.slot)}, key #{p.done.keyFrom.toString()} → #{(p.done.keyFrom + 1n).toString()}
      {p.done.computeUnits ? `, ${num(p.done.computeUnits)} CU` : ""}
      {p.done.fee !== null ? `, fee ${sol(BigInt(p.done.fee), 6)} SOL` : ""}.{" "}
      <a className="underline underline-offset-4" href={explorerTx(p.done.signature, p.network)} target="_blank" rel="noreferrer">Transaction</a>
    </div>
  );
}

function Review(p: { plan: Plan; v: VaultView; ownerLamports: bigint | null; onConfirm: () => void; onCancel: () => void; busy: string | null }) {
  const { config } = useApp();
  const cu = config.withdrawCu;
  const lowFee = p.ownerLamports !== null && p.ownerLamports < FEE_LAMPORTS * 2n;
  return (
    <div className="rounded-[14px] border border-line-strong bg-surface p-6">
      <div className="eyebrow">Review · what both keys will sign</div>
      <p className="display mt-3 text-[26px]">{p.plan.label}</p>
      <dl className="mono mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[12px]">
        <dt className="text-muted">destination</dt><dd className="break-all">{p.plan.destination}</dd>
        <dt className="text-muted">vault</dt><dd className="break-all">{p.v.address.toBase58()}</dd>
        <dt className="text-muted">one-time key</dt><dd>#{p.v.state.keyIndex.toString()} → #{(p.v.state.keyIndex + 1n).toString()}</dd>
        <dt className="text-muted">network fee</dt><dd>{sol(FEE_LAMPORTS, 6)} SOL (one signature), no priority fee{cu ? `; a SOL withdrawal used ${num(cu.min)} to ${num(cu.max)} compute units in ${cu.runs} test runs of the release build` : ""}</dd>
      </dl>
      <p className="mt-4 text-[13px] text-muted">Lean Key simulates the transaction before it uses key #{p.v.state.keyIndex.toString()}. Once it signs, this key can sign only this intent: a retry sends the same transfer again.</p>
      {lowFee && <p className="mt-3 text-[13px] text-danger">Your wallet has {sol(p.ownerLamports!, 6)} SOL: not enough for the fee.</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button onClick={p.onConfirm} disabled={!!p.busy || lowFee}>{p.busy ?? "Sign with both keys"}</Button>
        <Button kind="ghost" onClick={p.onCancel} disabled={!!p.busy}>Back</Button>
      </div>
    </div>
  );
}

function Withdraw(p: { v: VaultView; ownerLamports: bigint | null; onDone: () => void }) {
  const { account } = useApp();
  const x = useTwoKeySend(p.v, p.onDone);
  const [assetKey, setAssetKey] = useState("sol");
  const [amount, setAmount] = useState("");
  const [dest, setDest] = useState(account?.address ?? "");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const asset: Asset = useMemo(() => {
    const h = p.v.tokens.find((t) => t.account.toBase58() === assetKey);
    return h ? { kind: "token", holding: h } : { kind: "sol" };
  }, [assetKey, p.v.tokens]);
  const decimals = asset.kind === "sol" ? 9 : asset.holding.decimals;
  const max = asset.kind === "sol" ? p.v.available : asset.holding.amount;

  const review = () => {
    setFormError(null);
    try {
      new PublicKey(dest.trim());
    } catch {
      return setFormError("The destination is not a Solana address.");
    }
    let amt: bigint;
    try {
      amt = parseUnits(amount.trim(), decimals);
    } catch (e) {
      return setFormError(e instanceof Error ? e.message : "Enter an amount.");
    }
    if (amt <= 0n) return setFormError("Enter an amount above zero.");
    if (amt > max) return setFormError(`At most ${formatUnits(max, decimals)} can be withdrawn.`);
    const sym = asset.kind === "sol" ? "SOL" : `of ${asset.holding.mint.toBase58().slice(0, 6)}…`;
    setPlan({ action: asset.kind === "sol" ? 1 : 2, asset, amount: amt, destination: dest.trim(), label: `Send ${formatUnits(amt, decimals)} ${sym} to ${dest.trim().slice(0, 4)}…${dest.trim().slice(-4)}` });
  };

  if (!x.hasTwokey) return <p className="text-[14px] text-muted">The Lean Key extension is needed for the hash signature.</p>;
  if (plan && !x.done)
    return (
      <div>
        <Review plan={plan} v={p.v} ownerLamports={p.ownerLamports} busy={x.stage} onCancel={() => setPlan(null)} onConfirm={() => x.run(plan)} />
        <div className="mt-4"><ErrorNote error={x.error} /></div>
      </div>
    );
  return (
    <div className="max-w-[620px]">
      <div className="grid gap-4">
        <label className="grid gap-1.5">
          <span className="text-[13px] text-muted">Asset</span>
          <select value={assetKey} onChange={(e) => { setAssetKey(e.target.value); setAmount(""); }} className="h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[14px]">
            <option value="sol">SOL · {sol(p.v.available, 6)} available</option>
            {p.v.tokens.map((t) => <option key={t.account.toBase58()} value={t.account.toBase58()}>{t.mint.toBase58().slice(0, 8)}… · {formatUnits(t.amount, t.decimals)}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="flex justify-between text-[13px] text-muted">Amount <button type="button" className="draw text-key-a" onClick={() => setAmount(formatUnits(max, decimals))}>Max</button></span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.0" className="mono h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[14px] outline-none focus:border-key-a" />
        </label>
        <label className="grid gap-1.5">
          <span className="text-[13px] text-muted">To</span>
          <input value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} className="mono h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[13px] outline-none focus:border-key-a" />
        </label>
      </div>
      <div className="mt-4"><ErrorNote error={formError} /></div>
      <div className="mt-5"><Button onClick={review} disabled={max === 0n}>Review</Button></div>
      <Result done={x.done} network={x.network} what="Sent" />
    </div>
  );
}

function Close(p: { v: VaultView; onDone: () => void }) {
  const { account } = useApp();
  const x = useTwoKeySend(p.v, p.onDone);
  const [dest, setDest] = useState(account?.address ?? "");
  const [sure, setSure] = useState(false);
  const blocking = p.v.tokens.length > 0;
  if (!x.hasTwokey) return <p className="text-[14px] text-muted">The Lean Key extension is needed for the hash signature.</p>;
  return (
    <div className="max-w-[620px]">
      <p className="text-[14px] leading-relaxed text-muted">
        Closing sends every lamport above rent to the address below and marks the vault closed. Its address can never be opened again; {sol(p.v.rentMin, 8)} SOL of rent stays in it as a tombstone.
      </p>
      {blocking ? (
        <p className="mt-4 rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">
          The vault still has {p.v.tokens.length} token account{p.v.tokens.length > 1 ? "s" : ""}. Withdraw the tokens and close the empty token accounts first (the close account link above): this app does not offer withdrawals from a closed vault.
        </p>
      ) : (
        <>
          <label className="mt-5 grid gap-1.5">
            <span className="text-[13px] text-muted">Send the balance to</span>
            <input value={dest} onChange={(e) => setDest(e.target.value)} spellCheck={false} className="mono h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[13px] outline-none focus:border-key-a" />
          </label>
          <label className="mt-4 flex items-center gap-2 text-[14px]">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            I understand the vault cannot be reopened.
          </label>
          <div className="mt-5">
            <Button
              kind="danger"
              disabled={!sure || !!x.stage}
              onClick={() => {
                try {
                  new PublicKey(dest.trim());
                } catch {
                  return;
                }
                x.run({ action: 4, asset: { kind: "sol" }, amount: 0n, destination: dest.trim(), label: "Close the vault" });
              }}
            >
              {x.stage ?? `Close and send ${sol(p.v.available, 6)} SOL`}
            </Button>
          </div>
        </>
      )}
      <div className="mt-4"><ErrorNote error={x.error} /></div>
      <Result done={x.done} network={x.network} what="Vault closed" />
    </div>
  );
}

function Pending(p: { v: VaultView; onDone: () => void }) {
  const { twokey } = useApp();
  const [pi, setPi] = useState<PendingIntent | null>(null);
  const x = useTwoKeySend(p.v, p.onDone);
  useEffect(() => {
    if (!twokey) return;
    tk.pendingIntent(twokey, { vault: p.v.address.toBase58(), keyIndex: p.v.state.keyIndex.toString() }).then(setPi).catch(() => setPi(null));
  }, [twokey, p.v]);
  if (!pi || x.done) return x.done ? <Result done={x.done} network={x.network} what="Sent" /> : null;
  const amount = pi.action === 1 || pi.action === 4 ? `${sol(BigInt(pi.amount), 6)} SOL` : pi.asset ? `${pi.amount} base units of ${pi.asset.slice(0, 6)}…` : pi.amount;
  const what = pi.action === 4 ? "Close the vault" : pi.action === 3 ? "Close a token account" : `Send ${amount}`;
  return (
    <div className="mb-8 rounded-[14px] border border-key-a/40 bg-surface p-6">
      <div className="eyebrow text-key-a">Key #{pi.keyIndex} already signed an intent</div>
      <p className="mt-3 text-[15px]">{what} to <span className="mono text-[13px]">{pi.destination}</span></p>
      <p className="mt-2 text-[13px] text-muted">It has not landed yet. This key can sign nothing else, so the only way forward is to send exactly this intent again.</p>
      <div className="mt-4">
        <Button
          onClick={() =>
            x.run({
              action: pi.action as 1 | 2 | 3 | 4,
              asset: pi.asset ? { kind: "token", holding: p.v.tokens.find((t) => t.mint.toBase58() === pi.asset) ?? ({ mint: new PublicKey(pi.asset) } as TokenHolding) } : { kind: "sol" },
              amount: BigInt(pi.amount),
              destination: pi.destination,
              label: what,
            })
          }
          disabled={!!x.stage}
        >
          {x.stage ?? "Retry this intent"}
        </Button>
      </div>
      <div className="mt-4"><ErrorNote error={x.error} /></div>
    </div>
  );
}

function CloseTokenButton(p: { v: VaultView; holding: TokenHolding; onDone: () => void }) {
  const { account } = useApp();
  const x = useTwoKeySend(p.v, p.onDone);
  if (!x.hasTwokey || !account) return null;
  return (
    <span className="flex items-center gap-2">
      <button
        disabled={!!x.stage}
        title={x.error ?? "Close this empty token account and return its rent to you (uses one key)"}
        onClick={() => x.run({ action: 3, asset: { kind: "token", holding: p.holding }, amount: 0n, destination: account.address, label: "Close the token account" })}
        className={`draw text-[12px] ${x.error ? "text-danger" : "text-key-a"}`}
      >
        {x.stage ? "closing…" : x.error ? "failed, retry" : "close account"}
      </button>
    </span>
  );
}

/* ---------------------------------------------------------------- deposit */

function Deposit(p: { v: VaultView; onDone: () => void }) {
  const { config, connection, wallet, account, openModal } = useApp();
  const network = config.network as Network;
  const [holdings, setHoldings] = useState<TokenHolding[] | null>(null);
  const [assetKey, setAssetKey] = useState("sol");
  const [amount, setAmount] = useState("");
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Sent | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);

  useEffect(() => {
    if (!account) return;
    const owner = new PublicKey(account.address);
    tokenHoldings(connection, owner).then((h) => setHoldings(h.filter((x) => x.amount > 0n))).catch(() => setHoldings([]));
    connection.getBalance(owner, "confirmed").then((b) => setBalance(BigInt(b))).catch(() => {});
  }, [account, connection]);

  if (!account || !wallet) return <Button onClick={openModal}>Connect a wallet to deposit</Button>;
  const h = holdings?.find((x) => x.account.toBase58() === assetKey) ?? null;
  const decimals = h ? h.decimals : 9;
  // keep a little SOL for the fee; null while the balance is unknown (then the chain decides)
  const max: bigint | null = h ? h.amount : balance === null ? null : balance > 10_000n ? balance - 10_000n : 0n;

  const submit = async () => {
    setError(null);
    setDone(null);
    try {
      const amt = parseUnits(amount.trim(), decimals);
      if (amt <= 0n) throw new Error("Enter an amount above zero.");
      if (max !== null && amt > max) throw new Error(`At most ${formatUnits(max, decimals)} (a little SOL stays for the fee).`);
      const owner = new PublicKey(account.address);
      let ixs;
      if (!h) {
        ixs = [SystemProgram.transfer({ fromPubkey: owner, toPubkey: p.v.address, lamports: amt })];
      } else {
        const m = await getMint(connection, h.mint);
        if (m.transferHook) throw new Error("This mint has a transfer hook. Lean Key refuses such tokens: a hook could run code the intent does not describe, and they could not be withdrawn.");
        const { ata, instruction } = createAtaIdempotentIx(owner, p.v.address, m.mint, m.tokenProgram);
        ixs = [instruction, transferCheckedIx({ source: h.account, mint: m.mint, destination: ata, authority: owner, amount: amt, decimals: m.decimals, tokenProgram: m.tokenProgram })];
      }
      const sent = await signAndSend(connection, wallet, account, network, ixs, (s) => setStage(s === "signing" ? `Sign in ${wallet.name}…` : s === "sending" ? "Sending…" : "Waiting for confirmation…"));
      setDone(sent);
      setAmount("");
      p.onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStage(null);
    }
  };

  return (
    <div className="max-w-[620px]">
      <p className="text-[14px] text-muted">A deposit is an ordinary transfer: only your wallet signs. You can also send to the vault address from anywhere, or scan the QR code.</p>
      <div className="mt-5 grid gap-4">
        <label className="grid gap-1.5">
          <span className="text-[13px] text-muted">From your wallet</span>
          <select value={assetKey} onChange={(e) => { setAssetKey(e.target.value); setAmount(""); }} className="h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[14px]">
            <option value="sol">SOL{balance !== null ? ` · ${sol(balance, 6)}` : ""}</option>
            {(holdings ?? []).map((t) => <option key={t.account.toBase58()} value={t.account.toBase58()}>{t.mint.toBase58().slice(0, 8)}… · {formatUnits(t.amount, t.decimals)}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className="flex justify-between text-[13px] text-muted">Amount {max !== null && <button type="button" className="draw text-key-a" onClick={() => setAmount(formatUnits(max, decimals))}>Max</button>}</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.0" className="mono h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[14px] outline-none focus:border-key-a" />
        </label>
      </div>
      {network === "mainnet" && !h && (() => {
        try {
          const after = p.v.lamports + parseUnits(amount || "0", 9);
          return after > BigInt(Math.round((config.mainnetLimitSol ?? 10) * 1e9)) ? <p className="mt-3 text-[13px] text-danger">After this deposit the vault would hold more than the recommended {config.mainnetLimitSol} SOL. Lean Key is an unaudited beta.</p> : null;
        } catch {
          return null;
        }
      })()}
      <div className="mt-4"><ErrorNote error={error} /></div>
      <div className="mt-5"><Button onClick={submit} disabled={!!stage || !amount}>{stage ?? "Deposit"}</Button></div>
      {done && (
        <p className="mt-4 text-[14px] text-key-b">
          Deposited in slot {num(done.slot)}. <a className="underline underline-offset-4" href={explorerTx(done.signature, network)} target="_blank" rel="noreferrer">Transaction</a>
        </p>
      )}
    </div>
  );
}
