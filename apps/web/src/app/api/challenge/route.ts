import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { challengeAttempts, challengeVault, connection, programKey } from "@/lib/server/chain";
import { NETWORK, challengeFile } from "@/lib/server/config";
import { getVault } from "@twokey/core";

export const dynamic = "force-dynamic";

/** The Open Key Challenge: the vault, its balance and every failed attempt on it. */
export async function GET() {
  const vault = challengeVault();
  const pid = programKey();
  if (!vault || !pid) return NextResponse.json({ network: NETWORK, vault: null });
  try {
    const file = challengeFile();
    const v = await getVault(connection(), pid, new PublicKey(vault));
    const attempts = await challengeAttempts(50);
    return NextResponse.json(
      {
        network: NETWORK,
        programId: pid.toBase58(),
        vault,
        owner: v?.state.owner.toBase58() ?? file?.owner ?? null,
        keyIndex: v?.state.keyIndex.toString() ?? null,
        closed: v?.state.closed ?? null,
        lamports: v?.lamports.toString() ?? "0",
        // the owner's Ed25519 secret key is public on purpose, only when it belongs to this vault
        ownerSecretBase58: file && file.vault === vault ? file.ownerSecretBase58 : null,
        ownerSecretJson: file && file.vault === vault ? file.ownerSecretJson : null,
        failedAttempts: attempts.length,
        attempts,
      },
      { headers: { "cache-control": "public, max-age=10" } },
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
