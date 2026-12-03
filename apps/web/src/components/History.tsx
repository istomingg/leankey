"use client";
import type { HistoryEntry } from "@twokey/core";
import { formatUnits } from "@twokey/core";
import { ago, explorerTx, num, sol } from "@/lib/format";

const LABEL: Record<string, string> = {
  opened: "Opened",
  deposit: "Deposit",
  "withdraw-sol": "Withdrawal",
  "withdraw-token": "Token withdrawal",
  "close-token-account": "Token account closed",
  "close-vault": "Vault closed",
  refused: "Refused",
  other: "Other",
};

function amount(e: HistoryEntry) {
  if (e.amount === undefined) return "";
  if (e.kind === "withdraw-token" || (e.kind === "deposit" && e.mint)) return `${e.decimals !== undefined ? formatUnits(e.amount, e.decimals) : e.amount.toString()} ${e.mint ? `${e.mint.slice(0, 4)}…` : ""}`;
  return `${sol(e.amount, 4)} SOL`;
}

/** A vault's history as decoded from its transactions. */
export function History(p: { entries: HistoryEntry[] | null; network: string; empty?: string }) {
  if (!p.entries) return <p className="py-6 text-[14px] text-muted">Reading the chain…</p>;
  if (!p.entries.length) return <p className="py-6 text-[14px] text-muted">{p.empty ?? "No transactions yet."}</p>;
  return (
    <ol className="divide-y divide-line border-y border-line">
      {p.entries.map((e) => (
        <li key={`${e.signature}-${e.kind}`} className="grid gap-1 py-3 text-[13px] sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-baseline sm:gap-4">
          <span className={e.ok ? (e.kind === "refused" ? "text-danger" : "text-ink") : "text-danger"}>
            {e.ok ? LABEL[e.kind] : "Failed"}
            {e.keyIndex !== undefined && e.kind !== "deposit" && <span className="mono ml-2 text-[11px] text-muted">key #{e.keyIndex.toString()}</span>}
          </span>
          <span className="min-w-0 truncate text-muted">
            {e.ok ? (
              <>
                <span className="text-ink">{amount(e)}</span>
                {e.destination && <span className="mono text-[11px]"> → {e.destination.slice(0, 6)}…{e.destination.slice(-4)}</span>}
                {e.computeUnits ? <span className="mono text-[11px]"> · {num(e.computeUnits)} CU</span> : null}
              </>
            ) : (
              <span className="text-danger">{e.error}</span>
            )}
          </span>
          <a className="mono draw text-[11px] text-muted hover:text-ink" href={explorerTx(e.signature, p.network)} target="_blank" rel="noreferrer">
            {ago(e.blockTime)} ↗
          </a>
        </li>
      ))}
    </ol>
  );
}
