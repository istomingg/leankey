"use client";
/** The live half of /challenge: the published key, the balance and every refused attempt, from the chain. */
import { useEffect, useState } from "react";
import { onLive } from "@/lib/live";
import { ago, explorerAddress, explorerTx, sol } from "@/lib/format";
import { CopyButton } from "./ui";

interface Attempt {
  signature: string;
  slot: number;
  blockTime: number | null;
  signer: string | null;
  error: string;
  errorCode: number | null;
}
interface Challenge {
  network: string;
  vault: string | null;
  programId?: string;
  owner?: string | null;
  keyIndex?: string | null;
  closed?: boolean | null;
  lamports?: string;
  ownerSecretBase58?: string | null;
  ownerSecretJson?: string | null;
  failedAttempts?: number;
  attempts?: Attempt[];
  error?: string;
}

export function ChallengeLive() {
  const [c, setC] = useState<Challenge | null>(null);
  const [fmt, setFmt] = useState<"base58" | "json">("base58");
  useEffect(() => {
    const load = () => fetch("/api/challenge", { cache: "no-store" }).then((r) => r.json()).then(setC).catch(() => {});
    load();
    const off = onLive((e) => {
      if (e.challenge && !e.replay) setTimeout(load, 2500);
    });
    const t = setInterval(load, 60_000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);

  if (c && !c.vault) return <p className="text-[15px] text-muted">The challenge vault is not set up on this network yet.</p>;
  if (c?.error) return <p role="alert" className="text-[15px] text-danger">Could not read the challenge vault: {c.error}</p>;
  const secret = fmt === "base58" ? c?.ownerSecretBase58 : c?.ownerSecretJson;
  const net = c?.network ?? "";
  return (
    <div className="space-y-6">
      <div className="rounded-[14px] border border-key-a/40 bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="eyebrow text-key-a">The owner&apos;s Ed25519 secret key, published</div>
          <div className="flex items-center gap-2">
            <div role="tablist" aria-label="Key format" className="flex rounded-full border border-line p-0.5">
              {(["base58", "json"] as const).map((f) => (
                <button key={f} role="tab" aria-selected={fmt === f} onClick={() => setFmt(f)} className={`mono rounded-full px-3 py-1 text-[11px] ${fmt === f ? "bg-ink text-on-ink" : "text-muted hover:text-ink"}`}>
                  {f === "base58" ? "Base58" : "JSON array"}
                </button>
              ))}
            </div>
            {secret && <CopyButton text={secret} />}
          </div>
        </div>
        <p className={`mono mt-6 leading-[1.65] text-ink ${fmt === "base58" ? "" : "break-all"} ${fmt === "base58" ? "text-[clamp(15px,2.1vw,26px)] tracking-[0.05em]" : "text-[12px]"}`}>
          {secret ? (fmt === "base58" ? (secret.match(/.{1,4}/g) ?? []).map((g, i) => <span key={i} className="mr-[0.6em] inline-block">{g}</span>) : secret) : "…"}
        </p>
        <dl className="mono mt-6 grid gap-x-8 gap-y-2 border-t border-line pt-5 text-[12px] sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-muted">Owner (public key)</dt>
            <dd className="truncate">{c?.owner ? <a className="draw" href={explorerAddress(c.owner, net)} target="_blank" rel="noreferrer">{c.owner}</a> : "…"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted">Vault</dt>
            <dd className="truncate">{c?.vault ? <a className="draw" href={explorerAddress(c.vault, net)} target="_blank" rel="noreferrer">{c.vault}</a> : "…"}</dd>
          </div>
        </dl>
      </div>

      <div className="grid gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-3">
        <div className="bg-surface p-6">
          <div className="eyebrow">Balance</div>
          <div className="engraved mt-2 text-[46px] leading-none">{c?.lamports ? sol(c.lamports, 4) : "—"}</div>
          <div className="mt-2 text-[12px] text-muted">SOL in the vault, read now from {net}</div>
        </div>
        <div className="bg-surface p-6">
          <div className="eyebrow">Refused attempts</div>
          <div className="engraved mt-2 text-[46px] leading-none text-danger">{c?.failedAttempts ?? "—"}</div>
          <div className="mt-2 text-[12px] text-muted">failed transactions on the vault</div>
        </div>
        <div className="bg-surface p-6">
          <div className="eyebrow">Current one-time key</div>
          <div className="engraved mt-2 text-[46px] leading-none">#{c?.keyIndex ?? "—"}</div>
          <div className="mt-2 text-[12px] text-muted">{c?.closed ? "vault closed" : "unchanged until a valid withdrawal"}</div>
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <h3 className="text-[18px] font-semibold">Attempts</h3>
          <span className="mono text-[11px] text-muted">live · newest first</span>
        </div>
        {c?.attempts && c.attempts.length > 0 ? (
          <ol className="mt-3 divide-y divide-line border-y border-line">
            {c.attempts.map((a) => (
              <li key={a.signature} className="grid gap-1 py-3 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-baseline sm:gap-4">
                <span className="mono text-[11px] text-muted">{ago(a.blockTime)}</span>
                <span className="mono truncate text-[12px]">{a.signer ? <a className="draw" href={explorerAddress(a.signer, net)} target="_blank" rel="noreferrer">{a.signer}</a> : "unknown signer"}</span>
                <span className="truncate text-[13px] text-danger">{a.error}</span>
                <a className="mono draw text-[11px] text-muted hover:text-ink" href={explorerTx(a.signature, net)} target="_blank" rel="noreferrer">
                  {a.signature.slice(0, 8)}… ↗
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 border-y border-line py-6 text-[14px] text-muted">{c ? "No attempts yet. Be the first." : "Reading the chain…"}</p>
        )}
      </div>
    </div>
  );
}
