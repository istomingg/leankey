import { PublicKey } from "@solana/web3.js";
import { ascii, u64le } from "./bytes";

export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const COMPUTE_BUDGET_PROGRAM_ID = new PublicKey("ComputeBudget111111111111111111111111111111");

/** The vault of `owner` with id `vaultId`: the program's address for `["vault", owner, vault_id_le]`. */
export function vaultAddress(programId: PublicKey, owner: PublicKey, vaultId: bigint): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([ascii("vault"), owner.toBytes(), u64le(vaultId)], programId);
}

/** The associated token account of `owner` (on or off curve) for `mint`. */
export function associatedTokenAddress(
  owner: PublicKey,
  mint: PublicKey,
  tokenProgram: PublicKey = TOKEN_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}
