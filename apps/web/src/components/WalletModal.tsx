"use client";
import { useEffect, useRef, useState } from "react";
import { useApp } from "./Providers";
import { LEANKEY_ENTRY, WALLET_CATALOG, catalogEntryFor, isMobile } from "@/lib/walletCatalog";

/** The connect dialog: Lean Key first, then installed wallets, then the rest of the catalog. */
export function WalletModal(p: { open: boolean; onClose: () => void }) {
  const { wallets, connect, connecting, error } = useApp();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (p.open && !d.open) d.showModal();
    if (!p.open && d.open) d.close();
  }, [p.open]);

  const installed = [...wallets].sort((a, b) => (a.name === "Lean Key" ? -1 : b.name === "Lean Key" ? 1 : 0));
  const installedIds = new Set(installed.map((w) => catalogEntryFor(w.name)?.id ?? w.name));
  const rest = WALLET_CATALOG.filter((w) => !installedIds.has(w.id));
  // read after hydration: the server cannot know the device or the URL
  const [env, setEnv] = useState({ mobile: false, here: "" });
  useEffect(() => setEnv({ mobile: isMobile(), here: window.location.href }), []);
  const { mobile, here } = env;

  return (
    <dialog
      ref={ref}
      onClose={p.onClose}
      onClick={(e) => {
        if (e.target === ref.current) p.onClose();
      }}
      aria-labelledby="wallet-title"
      className="m-auto w-[min(460px,calc(100vw-24px))] rounded-[18px] border border-line bg-surface p-0 text-ink shadow-[var(--shadow-3,0_24px_80px_-40px_rgba(6,10,23,0.45))] backdrop:bg-[#060a17]/55 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <div>
          <h2 id="wallet-title" className="display text-[22px]">Connect a wallet</h2>
          <p className="mt-0.5 text-[13px] text-muted">Your wallet signs as the owner (Key A). Lean Key adds the post-quantum key (Key B).</p>
        </div>
        <button type="button" onClick={p.onClose} className="rounded-full px-3 py-1 text-[13px] text-muted hover:text-ink" aria-label="Close">
          Close
        </button>
      </div>
      <div className="max-h-[min(70vh,560px)] overflow-y-auto px-3 py-3">
        {installed.length > 0 && <div className="eyebrow px-2 pb-2 pt-1">Installed</div>}
        <ul className="space-y-1">
          {installed.map((w) => {
            const entry = catalogEntryFor(w.name);
            const isTwokey = w.name === "Lean Key";
            return (
              <li key={w.name}>
                <button
                  type="button"
                  onClick={() => connect(w)}
                  disabled={!!connecting}
                  className={`flex w-full items-center gap-3 rounded-[10px] border px-3 py-2.5 text-left transition-colors ${isTwokey ? "border-key-b/50 hover:border-key-b" : "border-transparent hover:border-line-strong"} disabled:opacity-60`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.icon} alt="" width={32} height={32} className="size-8 rounded-[8px]" />
                  <span className="flex-1">
                    <span className="block text-[15px] font-medium">{w.name}</span>
                    <span className="block text-[12px] text-muted">{isTwokey ? "Hot account inside the extension (built-in owner)" : entry?.note ?? "Detected"}</span>
                  </span>
                  <span className="mono text-[11px] text-muted">{connecting === w.name ? "connecting…" : "connect"}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {rest.length > 0 && <div className="eyebrow px-2 pb-2 pt-4">{installed.length ? "More wallets" : "Wallets"}</div>}
        <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {rest.map((w) => {
            const href = w.id === LEANKEY_ENTRY.id ? w.install : mobile && w.browse ? w.browse(here) : w.install;
            return (
              <li key={w.id} className={w.id === LEANKEY_ENTRY.id ? "sm:col-span-2" : ""}>
                <a
                  href={href}
                  target={w.id === LEANKEY_ENTRY.id ? undefined : "_blank"}
                  rel="noreferrer"
                  className={`flex items-center gap-3 rounded-[10px] border px-3 py-2.5 transition-colors ${w.id === LEANKEY_ENTRY.id ? "border-key-b/50 hover:border-key-b" : "border-transparent hover:border-line-strong"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.icon} alt="" width={28} height={28} className="size-7 rounded-[7px]" />
                  <span className="flex-1">
                    <span className="block text-[14px] font-medium">{w.name}</span>
                    {w.note && <span className="block text-[12px] text-muted">{w.note}</span>}
                  </span>
                  <span className="mono text-[11px] text-muted">{w.id === LEANKEY_ENTRY.id ? "install" : mobile && w.browse ? "open" : "get"}</span>
                </a>
              </li>
            );
          })}
        </ul>
        {error && (
          <p role="alert" className="mx-2 mt-3 rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        )}
        <p className="px-2 pb-1 pt-4 text-[12px] leading-relaxed text-muted">Any wallet that supports the Solana Wallet Standard appears under Installed. Lean Key never asks for your seed phrase on this site.</p>
      </div>
    </dialog>
  );
}
