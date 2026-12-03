import { NextResponse } from "next/server";
import { stats } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

/** Vaults, SOL held, withdrawals, failed attempts: from getProgramAccounts and the program's transactions (30 s cache). */
export async function GET() {
  try {
    return NextResponse.json(await stats(), { headers: { "cache-control": "public, max-age=15" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
