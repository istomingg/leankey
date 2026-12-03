"use client";
/**
 * Verification without trusting this site: everything below is read from the chain through the
 * RPC and hashed in your browser. The expected values come from the signed release manifest.
 */
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { decodeVault, getVault, toHex, vaultAddress, vaultHistory, type HistoryEntry, type VaultView } from "@twokey/core";
import { useApp } from "./Providers";
import { Check } from "./Brand";
import { Button } from "./ui";
import { History } from "./History";
import { explorerAddress, sol } from "@/lib/format";

const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";

interface ProgramCheck {
  exists: boolean;
  executable: boolean;
  loader: string;
  programData: string | null;
  authority: string | null;
  deploySlot: bigint | null;
  sha256: string | null;
  matches: boolean;
  padded: boolean;
}

export function VerifyProgram(p: { expectedSha256: string | null; expectedBytes: number | null; network: string }) {
  const { connection, programId } = useApp();
  const [r, setR] = useState<ProgramCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!programId) return;
    (async () => {
      try {
        const acc = await connection.getAccountInfo(programId, "confirmed");
        if (!acc) {
          setR({ exists: false, executable: false, loader: "", programData: null, authority: null, deploySlot: null, sha256: null, matches: false, padded: false });
          return;
        }
        const loader = acc.owner.toBase58();
        let programData: string | null = null;
        let authority: string | null = null;
        let deploySlot: bigint | null = null;
        let hash: string | null = null;
        let padded = false;
        if (loader === LOADER && acc.data.length >= 36 && acc.data.readUInt32LE(0) === 2) {
          const pd = new PublicKey(acc.data.subarray(4, 36));
          programData = pd.toBase58();
          const d = await connection.getAccountInfo(pd, "confirmed");
          if (d) {
            const b = d.data;
            deploySlot = b.readBigUInt64LE(4);
            authority = b[12] === 1 ? new PublicKey(b.subarray(13, 45)).toBase58() : null;
            const n = p.expectedBytes ?? b.length - 45;
            hash = toHex(sha256(b.subarray(45, 45 + n)));
            padded = b.subarray(45 + n).every((x) => x === 0);
          }
        }
        setR({ exists: true, executable: acc.executable, loader, programData, authority, deploySlot, sha256: hash, matches: !!hash && hash === p.expectedSha256, padded });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [connection, programId, p.expectedBytes, p.expectedSha256]);

  if (!programId) return <p className="text-muted">No program id is configured.</p>;
  if (error) return <p role="alert" className="text-danger">Could not read the program: {error}</p>;
  if (!r) return <p className="text-[14px] text-muted">Reading {programId.toBase58()} from {p.network}…</p>;
  return (
    <ul>
      <Check ok={r.exists} detail={<a className="draw" href={explorerAddress(programId.toBase58(), p.network)} target="_blank" rel="noreferrer">{programId.toBase58()}</a>}>The program account exists on {p.network}</Check>
      <Check ok={r.executable}>It is executable</Check>
      <Check ok={r.loader === LOADER} detail={r.loader}>It is owned by the upgradeable BPF loader</Check>
      <Check ok={r.matches} detail={<>deployed bytes sha256 {r.sha256 ?? "—"}<br />release sha256 {p.expectedSha256 ?? "—"}</>}>
        The deployed code is the release build
      </Check>
      <Check ok={r.padded} detail="everything after the program in the programdata account is zero">Nothing else is hidden in the account</Check>
      <Check ok={null} detail={r.authority ? `${r.authority}. Whoever holds this key can replace the program. Until it is revoked, that is a trust assumption.` : "none: the program can never be changed"}>
        Upgrade authority: {r.authority ? "set" : "revoked"}
      </Check>
      {r.deploySlot !== null && <Check ok={null} detail={`slot ${r.deploySlot.toString()} · programdata ${r.programData}`}>Last deployed</Check>}
    </ul>
  );
}

export function VerifyVault(p: { network: string }) {
  const { connection, programId } = useApp();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<{ v: VaultView; ownerProgram: string; pdaOk: boolean; size: number } | null>(null);
  const [hist, setHist] = useState<HistoryEntry[] | null>(null);

  const run = async (addr = input) => {
    if (!programId) return;
    setBusy(true);
    setError(null);
    setR(null);
    setHist(null);
    try {
      const a = new PublicKey(addr.trim());
      const acc = await connection.getAccountInfo(a, "confirmed");
      if (!acc) throw new Error("No account at this address on " + p.network + ".");
      if (!acc.owner.equals(programId)) throw new Error(`This account belongs to ${acc.owner.toBase58()}, not to the Lean Key program.`);
      const state = decodeVault(acc.data);
      const [pda, bump] = vaultAddress(programId, state.owner, state.vaultId);
      const v = await getVault(connection, programId, a);
      if (!v) throw new Error("Could not decode the vault.");
      setR({ v, ownerProgram: acc.owner.toBase58(), pdaOk: pda.equals(a) && bump === state.bump, size: acc.data.length });
      history.replaceState(null, "", `?vault=${a.toBase58()}`);
      setHist(await vaultHistory(connection, programId, a, 25));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("vault");
    if (q && programId) {
      setInput(q);
      run(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId]);

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="flex flex-col gap-3 sm:flex-row"
      >
        <label className="sr-only" htmlFor="vault-addr">Vault address</label>
        <input
          id="vault-addr"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Vault address"
          spellCheck={false}
          className="mono h-11 flex-1 rounded-[10px] border border-line-strong bg-bg px-3 text-[13px] outline-none focus:border-key-a"
        />
        <Button type="submit" disabled={busy || !input.trim()}>{busy ? "Checking…" : "Check vault"}</Button>
      </form>
      {error && <p role="alert" className="mt-4 text-[14px] text-danger">{error}</p>}
      {r && (
        <div className="mt-6 grid gap-8 lg:grid-cols-2">
          <ul>
            <Check ok={true} detail={r.ownerProgram}>Owned by the Lean Key program</Check>
            <Check ok={r.size === 91} detail={`${r.size} bytes`}>Has the vault layout</Check>
            <Check ok={r.pdaOk} detail={`seeds "vault" · owner · id ${r.v.state.vaultId.toString()} · bump ${r.v.state.bump}`}>The address is the vault&apos;s program-derived address</Check>
            <Check ok={!r.v.state.closed} detail={r.v.state.closed ? "closed: its address can never be reopened" : "open"}>State</Check>
          </ul>
          <dl className="mono grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-[12px]">
            <dt className="text-muted">owner</dt>
            <dd className="truncate"><a className="draw" href={explorerAddress(r.v.state.owner.toBase58(), p.network)} target="_blank" rel="noreferrer">{r.v.state.owner.toBase58()}</a></dd>
            <dt className="text-muted">balance</dt>
            <dd>{sol(r.v.lamports)} SOL ({sol(r.v.available)} available, {sol(r.v.rentMin)} rent)</dd>
            <dt className="text-muted">tokens</dt>
            <dd>{r.v.tokens.length ? r.v.tokens.map((t) => `${t.amount} raw of ${t.mint.toBase58().slice(0, 6)}…`).join(", ") : "none"}</dd>
            <dt className="text-muted">key</dt>
            <dd>#{r.v.state.keyIndex.toString()}</dd>
            <dt className="text-muted">key hash</dt>
            <dd className="break-all">{toHex(r.v.state.pkHash)}</dd>
            <dt className="text-muted">created</dt>
            <dd>slot {r.v.state.createdSlot.toString()}</dd>
          </dl>
          <div className="lg:col-span-2">
            <h3 className="mb-3 text-[16px] font-semibold">History</h3>
            <History entries={hist} network={p.network} />
          </div>
        </div>
      )}
    </div>
  );
}
