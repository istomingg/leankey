import { NextResponse } from "next/server";
import { release, releaseKeys } from "@/lib/server/release";

export const dynamic = "force-dynamic";

/** The signed release manifest (Ed25519 + ML-DSA-65) and the release public keys. */
export async function GET() {
  const r = release();
  if (!r) return NextResponse.json({ error: "no release built yet" }, { status: 404 });
  return NextResponse.json({ release: r, keys: releaseKeys() }, { headers: { "cache-control": "public, max-age=60" } });
}
