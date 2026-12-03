"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { findVaults, vaultAddress } from "@twokey/core";
import { useApp } from "../Providers";
import { Button, ErrorNote, LinkButton } from "../ui";
import { detectBrowser } from "../browsers";
import { BROWSERS, type BrowserId } from "@/lib/browsers";
import { twokey as tk } from "@/lib/wallets";
import { explorerTx, num, sol } from "@/lib/format";
import { signAndSend, toIx, type Network, type Sent } from "./tx";
import { VaultDetail } from "./VaultDetail";

interface Row {
  address: string;
  vaultId: bigint;
  keyIndex: bigint;
  lamports: bigint;
  closed: boolean;
}

export function AppClient() {
  const { config, connection, programId, wallet, account, twokey, openModal } = useApp();
  const network = config.network as Network;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelectedState] = useState<string | null>(null);
  // the open vault lives in the URL, so a reload or a shared link comes back to it
  const setSelected = useCallback((v: string | null) => {
    setSelectedState(v);
    history.replaceState(null, "", v ? `/app?vault=${v}` : "/app");
  }, []);
  const [creating, setCreating] = useState<string | null>(null);
  const [created, setCreated] = useState<(Sent & { vault: string }) | null>(null);
  const [browser, setBrowser] = useState<BrowserId | null>(null);
  const [mine, setMine] = useState<Record<string, boolean | null> | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    const b = detectBrowser();
    setBrowser(b === "mobile" ? null : b);
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search).get("vault");
    if (q) setSelectedState(q);
  }, []);

  const load = useCallback(async () => {
    if (!programId || !account) return;
    setError(null);
    try {
      const owner = new PublicKey(account.address);
      const vs = await findVaults(connection, programId, owner);
      setRows(
        vs
          .map((v) => ({ address: v.address.toBase58(), vaultId: v.state.vaultId, keyIndex: v.state.keyIndex, lamports: v.lamports, closed: v.state.closed }))
          .sort((a, b) => Number(a.vaultId - b.vaultId)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [programId, account, connection]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  // which vaults hold a key of this Lean Key's seed (a vault of this owner with another seed's key is a look-alike)
  const addrKey = (rows ?? []).map((x) => x.address).join(",");
  useEffect(() => {
    if (!twokey || !addrKey) return;
    setCheckError(null);
    const r = tk.checkVaults(twokey, { network, vaults: addrKey.split(",") });
    if (!r) return;
    r.then(setMine).catch((e) => setCheckError(e instanceof Error ? e.message : String(e)));
  }, [twokey, addrKey, network]);

  const create = async () => {
    if (!twokey || !wallet || !account || !programId) return;
    setError(null);
    setCreated(null);
    try {
      const used = new Set((rows ?? []).map((r) => r.vaultId));
      let id = 0n;
      while (used.has(id)) id++;
      // a closed vault's address stays taken: skip ids whose account exists in any state
      for (;;) {
        const [addr] = vaultAddress(programId, new PublicKey(account.address), id);
        if (!(await connection.getAccountInfo(addr))) break;
        id++;
      }
      setCreating("Approve the new vault in Lean Key…");
      const r = await tk.openVault(twokey, { network, owner: account.address, vaultId: id.toString() });
      const sent = await signAndSend(connection, wallet, account, network, [toIx(r.instruction)], (s) =>
        setCreating(s === "signing" ? `Sign the transaction in ${wallet.name}…` : s === "sending" ? "Sending…" : "Waiting for confirmation…"),
      );
      setCreated({ ...sent, vault: r.vault });
      await load();
      setSelected(r.vault);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(null);
    }
  };

  // not connected
  if (!account || !wallet) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="rounded-[14px] border border-line bg-surface p-7">
          <h2 className="display text-[30px]">Connect the wallet that will own the vault</h2>
          <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-muted">
            Your wallet is Key A: it signs every transaction, as usual. Lean Key, the extension, holds Key B and signs each withdrawal with a one-time hash signature. Use Phantom, Solflare, Backpack or any Wallet Standard wallet, or the account built into Lean Key.
          </p>
          <div className="mt-6">
            <Button onClick={openModal} size="lg">Connect a wallet</Button>
          </div>
        </div>
        <ExtensionCard present={!!twokey} browser={browser} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {!twokey && <ExtensionCard present={false} browser={browser} />}
      <ErrorNote error={error} />
      {created && (
        <p className="text-[14px] text-key-b">
          Vault opened in slot {num(created.slot)}{created.computeUnits ? `, ${num(created.computeUnits)} CU` : ""}.{" "}
          <a className="underline underline-offset-4" href={explorerTx(created.signature, network)} target="_blank" rel="noreferrer">Transaction</a>
        </p>
      )}
      {selected ? (
        <VaultDetail
          address={selected}
          seedMatch={mine?.[selected]}
          onBack={() => {
            setSelected(null);
            load();
          }}
          onChanged={() => {}}
        />
      ) : (
        <div>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="display text-[32px]">Your vaults</h2>
              <p className="mono mt-1 text-[12px] text-muted">owner {account.address} · {network}</p>
            </div>
            <Button onClick={create} disabled={!twokey || !!creating}>{creating ?? "Open a new vault"}</Button>
          </div>
          {checkError && rows && rows.length > 0 && <p className="mt-4 text-[13px] text-muted">Could not check which vaults hold your key: {checkError}</p>}
          <div className="mt-6 overflow-hidden rounded-[14px] border border-line bg-surface">
            {rows === null ? (
              <p className="p-6 text-[14px] text-muted">Reading vaults from {network}…</p>
            ) : rows.length === 0 ? (
              <div className="p-7">
                <p className="text-[15px]">No vaults for this wallet on {network} yet.</p>
                <p className="mt-2 text-[14px] text-muted">
                  Opening one costs the rent of a 91-byte account plus the network fee, and only the owner wallet signs. {twokey ? "" : "Install the extension first: it makes the one-time keys."}
                </p>
              </div>
            ) : (
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-line">
                    {["Vault", "Balance", "Key", ""].map((h, i) => <th key={i} className="eyebrow px-5 py-3 font-normal">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.address} className="border-b border-line last:border-0">
                      <td className="px-5 py-4">
                        <div className="text-[15px]">
                          Vault #{r.vaultId.toString()}
                          {r.closed && <span className="mono ml-2 text-[11px] text-muted">closed</span>}
                          {mine?.[r.address] === true && <span className="mono ml-2 text-[11px] text-key-b">your key</span>}
                          {mine?.[r.address] === false && <span className="mono ml-2 text-[11px] text-danger">another seed&apos;s key: do not deposit</span>}
                        </div>
                        <div className="mono mt-0.5 truncate text-[11px] text-muted">{r.address}</div>
                      </td>
                      <td className="mono px-5 py-4 text-[14px]">{sol(r.lamports, 4)} SOL</td>
                      <td className="mono px-5 py-4 text-[14px]">#{r.keyIndex.toString()}</td>
                      <td className="px-5 py-4 text-right">
                        <button onClick={() => setSelected(r.address)} className="draw text-[14px] text-key-a">Open</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ExtensionCard(p: { present: boolean; browser: BrowserId | null }) {
  if (p.present)
    return (
      <div className="porcelain p-7" style={{ borderColor: "color-mix(in srgb, var(--key-b-line) 40%, transparent)" }}>
        <div className="text-[13px] font-medium text-key-b">Key B</div>
        <h3 className="display mt-2 text-[24px]">Lean Key is installed</h3>
        <p className="mt-3 text-[14px] text-muted">It will ask you to approve each vault and each withdrawal, show what it signs, and sign one intent per key.</p>
      </div>
    );
  const meta = BROWSERS.find((b) => b.id === p.browser);
  const name = meta?.name ?? "your browser";
  return (
    <div className="porcelain p-7">
      <div className="text-[13px] font-medium text-key-b">Key B is missing</div>
      <h3 className="display mt-2 text-[24px]">Install Lean Key for {name}</h3>
      <p className="mt-3 text-[14px] text-muted">
        The second key lives in the extension. Without it you can look at vaults, but not open one or withdraw. After installing, set up your 24 words and reload this page.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-4">
        <LinkButton href={`/extension#${p.browser ?? "chrome"}`} arrow icon={meta ? <span className="btn-chip"><img src={meta.logo} alt="" width={19} height={19} className="size-[19px]" /></span> : undefined}>
          Install for {name}
        </LinkButton>
        <Link href="/cli" className="draw text-[14px] text-muted hover:text-ink">or use the CLI</Link>
      </div>
    </div>
  );
}
