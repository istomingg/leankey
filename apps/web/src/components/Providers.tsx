"use client";
/**
 * Client-side state shared by every page: the network the site runs against, the connected
 * wallet, whether the Lean Key extension is present, and the connect dialog.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { WalletAccount } from "@wallet-standard/base";
import { Connection, PublicKey } from "@solana/web3.js";
import { rpcConnection, type Network } from "@twokey/core";
import {
  connectWallet,
  disconnectWallet,
  findTwokey,
  lastWallet,
  listWallets,
  onAccountChange,
  onWalletsChanged,
  rememberWallet,
  type SolanaWallet,
} from "@/lib/wallets";
import { WalletModal } from "./WalletModal";

export interface PublicConfig {
  network: Network;
  programId: string;
  mainnetLimitSol: number;
  siteUrl: string;
  /** Measured compute units of a SOL withdrawal, from the release build's LiteSVM runs. */
  withdrawCu: { min: number; max: number; worst: number | null; runs: number } | null;
}

interface Ctx {
  config: PublicConfig;
  connection: Connection;
  programId: PublicKey | null;
  wallets: SolanaWallet[];
  twokey: SolanaWallet | null;
  wallet: SolanaWallet | null;
  account: WalletAccount | null;
  connecting: string | null;
  error: string | null;
  connect: (w: SolanaWallet) => Promise<void>;
  disconnect: () => Promise<void>;
  openModal: () => void;
}

const C = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(C);
  if (!c) throw new Error("useApp outside Providers");
  return c;
}

export function Providers(p: { config: PublicConfig; children: ReactNode }) {
  const [wallets, setWallets] = useState<SolanaWallet[]>([]);
  const [twokey, setTwokey] = useState<SolanaWallet | null>(null);
  const [wallet, setWallet] = useState<SolanaWallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const connection = useMemo(
    () => rpcConnection(typeof window === "undefined" ? `${p.config.siteUrl}/api/rpc` : `${window.location.origin}/api/rpc`),
    [p.config.siteUrl],
  );
  const programId = useMemo(() => (p.config.programId ? new PublicKey(p.config.programId) : null), [p.config.programId]);

  useEffect(() => {
    const refresh = () => {
      setWallets(listWallets());
      setTwokey(findTwokey());
    };
    refresh();
    return onWalletsChanged(refresh);
  }, []);

  // reconnect quietly to the wallet used last time
  useEffect(() => {
    if (wallet) return;
    const name = lastWallet();
    const w = name && wallets.find((x) => x.name === name);
    if (!w) return;
    connectWallet(w, true)
      .then((a) => {
        if (a) {
          setWallet(w);
          setAccount(a);
        }
      })
      .catch(() => {});
  }, [wallets, wallet]);

  useEffect(() => {
    if (!wallet) return;
    return onAccountChange(wallet, (accounts) => {
      const a = accounts.find((x) => x.chains.some((c) => c.startsWith("solana:"))) ?? null;
      setAccount(a);
      if (!a) setWallet(null);
    });
  }, [wallet]);

  const connect = useCallback(async (w: SolanaWallet) => {
    setConnecting(w.name);
    setError(null);
    try {
      const a = await connectWallet(w);
      setWallet(w);
      setAccount(a);
      rememberWallet(w.name);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(null);
    }
  }, []);

  const disconnect = useCallback(async () => {
    if (wallet) await disconnectWallet(wallet);
    setWallet(null);
    setAccount(null);
    rememberWallet(null);
  }, [wallet]);

  const value: Ctx = {
    config: p.config,
    connection,
    programId,
    wallets,
    twokey,
    wallet,
    account,
    connecting,
    error,
    connect,
    disconnect,
    openModal: () => setOpen(true),
  };
  return (
    <C.Provider value={value}>
      {p.children}
      <WalletModal open={open} onClose={() => setOpen(false)} />
    </C.Provider>
  );
}
