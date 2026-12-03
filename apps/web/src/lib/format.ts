import { formatUnits } from "@twokey/core";

export const sol = (lamports: bigint | string | number, digits?: number) => {
  const s = formatUnits(BigInt(lamports), 9);
  if (digits === undefined) return s;
  const [i, f = ""] = s.split(".");
  return f ? `${i}.${f.slice(0, digits).replace(/0+$/, "") || "0"}`.replace(/\.0$/, "") : i!;
};

export function ago(unix: number | null | undefined): string {
  if (!unix) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unix));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export function explorerTx(sig: string, network: string) {
  if (network === "mainnet") return `https://explorer.solana.com/tx/${sig}`;
  if (network === "localnet") return `https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}`;
  return `https://explorer.solana.com/tx/${sig}?cluster=${network}`;
}

export function explorerAddress(a: string, network: string) {
  if (network === "mainnet") return `https://explorer.solana.com/address/${a}`;
  if (network === "localnet") return `https://explorer.solana.com/address/${a}?cluster=custom&customUrl=${encodeURIComponent("http://127.0.0.1:8899")}`;
  return `https://explorer.solana.com/address/${a}?cluster=${network}`;
}

export const kb = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${(bytes / 1000).toFixed(0)} KB`);
export const num = (n: number) => n.toLocaleString("en-US");
