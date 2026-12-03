import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

let cached: { usd: number; at: number } | null = null;

/** SOL in USD from CoinGecko, cached 60 s. The only price source the site uses. */
export async function GET() {
  if (!cached || Date.now() - cached.at > 60_000) {
    try {
      const r = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", { cache: "no-store", signal: AbortSignal.timeout(5000) });
      const j = await r.json();
      if (typeof j?.solana?.usd === "number") cached = { usd: j.solana.usd, at: Date.now() };
    } catch {}
  }
  if (!cached) return NextResponse.json({ usd: null, source: "CoinGecko" });
  return NextResponse.json({ usd: cached.usd, at: cached.at, source: "CoinGecko" });
}
