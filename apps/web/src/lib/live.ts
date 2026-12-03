"use client";
/** One EventSource for the page, shared by every component that shows live chain data. */
import { useEffect, useState } from "react";

export interface LiveEvent {
  signature: string;
  slot: number;
  blockTime: number | null;
  kind: "opened" | "deposit" | "withdraw-sol" | "withdraw-token" | "close-token-account" | "close-vault" | "refused" | "other";
  ok: boolean;
  vault?: string;
  owner?: string;
  keyIndex?: string;
  amount?: string;
  mint?: string;
  decimals?: number;
  destination?: string;
  computeUnits?: number;
  error?: string;
  errorCode?: number;
  digits?: number[];
  challenge: boolean;
  replay: boolean;
}

type L = (e: LiveEvent) => void;
const listeners = new Set<L>();
const history: LiveEvent[] = [];
let source: EventSource | null = null;

function ensure() {
  if (source || typeof window === "undefined") return;
  source = new EventSource("/api/stream");
  source.addEventListener("event", (m) => {
    const e = JSON.parse((m as MessageEvent).data) as LiveEvent;
    if (history.some((h) => h.signature === e.signature && h.kind === e.kind && h.vault === e.vault)) return;
    history.push(e);
    if (history.length > 200) history.shift();
    for (const l of listeners) l(e);
  });
}

export function onLive(l: L): () => void {
  ensure();
  listeners.add(l);
  for (const e of history) l(e);
  return () => {
    listeners.delete(l);
  };
}

export function isWithdrawal(e: LiveEvent) {
  return e.ok && (e.kind === "withdraw-sol" || e.kind === "withdraw-token" || e.kind === "close-vault" || e.kind === "close-token-account");
}

export function useLatest(filter: (e: LiveEvent) => boolean): LiveEvent | null {
  const [e, setE] = useState<LiveEvent | null>(null);
  useEffect(
    () =>
      onLive((x) => {
        if (filter(x)) setE((cur) => (!cur || x.slot >= cur.slot ? x : cur));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return e;
}
