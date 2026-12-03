/** Clear signing: what a transaction does, by program, and what a simulation says it changes. */
import { PublicKey, VersionedTransaction, type Connection } from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  decodeInstruction,
  fromBase64,
  explainError,
  formatUnits,
  ACTION_NAME,
  readU64le,
} from "@twokey/core";

const KNOWN: Record<string, string> = {
  "11111111111111111111111111111111": "System Program",
  [TOKEN_PROGRAM_ID.toBase58()]: "Token Program",
  [TOKEN_2022_PROGRAM_ID.toBase58()]: "Token-2022",
  [ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()]: "Associated Token Account",
  [COMPUTE_BUDGET_PROGRAM_ID.toBase58()]: "Compute Budget",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "Memo",
  Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: "Memo (v1)",
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "Jupiter Aggregator v6",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpools",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium AMM v4",
  ComputeBudget111111111111111111111111111111: "Compute Budget",
};
for (const id of Object.values(PROGRAM_ID)) if (id) KNOWN[id] = "Lean Key";

export interface IxSummary {
  program: string;
  programId: string;
  known: boolean;
  text: string;
}

export interface TxSummary {
  instructions: IxSummary[];
  simulation: { ok: boolean; error?: string; solChange?: string; units?: number };
  warnings: string[];
}

function summarize(programId: PublicKey, data: Uint8Array, accounts: PublicKey[]): string {
  const id = programId.toBase58();
  if (id === "11111111111111111111111111111111" && data.length >= 12 && data[0] === 2)
    return `Transfer ${formatUnits(readU64le(data, 4), 9)} SOL to ${accounts[1]?.toBase58()}`;
  if ((programId.equals(TOKEN_PROGRAM_ID) || programId.equals(TOKEN_2022_PROGRAM_ID)) && data[0] === 12)
    return `Transfer ${formatUnits(readU64le(data, 1), data[9] ?? 0)} of mint ${accounts[1]?.toBase58()} to ${accounts[2]?.toBase58()}`;
  if ((programId.equals(TOKEN_PROGRAM_ID) || programId.equals(TOKEN_2022_PROGRAM_ID)) && data[0] === 4)
    return `Approve a delegate (${accounts[1]?.toBase58()}) to spend tokens`;
  if (programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) return `Create a token account for ${accounts[2]?.toBase58()}`;
  if (programId.equals(COMPUTE_BUDGET_PROGRAM_ID)) return data[0] === 2 ? `Compute limit ${new DataView(data.buffer, data.byteOffset).getUint32(1, true).toLocaleString("en-US")} units` : "Priority fee";
  if (KNOWN[id] === "Lean Key") {
    const d = decodeInstruction(programId, data, accounts);
    if (d?.intent) return `${ACTION_NAME[d.intent.action]} from vault ${accounts[1]?.toBase58()} (needs a one-time hash signature)`;
    if (d) return "Open a Lean Key vault";
  }
  return `${data.length} bytes of instruction data`;
}

export async function describeTransactions(conn: Connection, txs: string[], signer: string | null): Promise<TxSummary[]> {
  const out: TxSummary[] = [];
  for (const b64 of txs) {
    const tx = VersionedTransaction.deserialize(fromBase64(b64));
    const msg = tx.message;
    const keys = msg.staticAccountKeys;
    const warnings: string[] = [];
    if (msg.addressTableLookups?.length) warnings.push("Uses address lookup tables: some accounts are not shown.");
    const instructions = msg.compiledInstructions.map((ci) => {
      const programId = keys[ci.programIdIndex]!;
      const accounts = ci.accountKeyIndexes.map((i) => keys[i] ?? PublicKey.default);
      const name = KNOWN[programId.toBase58()];
      return { program: name ?? "Unknown program", programId: programId.toBase58(), known: !!name, text: summarize(programId, ci.data, accounts) };
    });
    if (instructions.some((i) => !i.known)) warnings.push("Calls a program Lean Key does not recognise. Only continue if you trust this site.");
    if (instructions.some((i) => i.text.startsWith("Approve a delegate"))) warnings.push("Gives another account the right to spend your tokens.");
    let simulation: TxSummary["simulation"] = { ok: false };
    try {
      const r = await conn.simulateTransaction(tx, {
        replaceRecentBlockhash: true,
        commitment: "confirmed",
        accounts: signer ? { addresses: [signer], encoding: "base64" } : undefined,
      });
      const before = signer ? BigInt(await conn.getBalance(new PublicKey(signer), "confirmed")) : 0n;
      const after = r.value.accounts?.[0] ? BigInt(r.value.accounts[0].lamports) : before;
      simulation = {
        ok: !r.value.err,
        error: r.value.err ? explainError(r.value.err, r.value.logs ?? []) : undefined,
        solChange: signer ? (after < before ? "-" : "+") + formatUnits(after < before ? before - after : after - before, 9) : undefined,
        units: r.value.unitsConsumed ?? undefined,
      };
    } catch (e) {
      simulation = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    out.push({ instructions, simulation, warnings });
  }
  return out;
}
