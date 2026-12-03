import type { Theorem } from "./server/release";

export const GROUPS = ["Authorization", "Conservation", "Lifecycle", "WOTS+", "Program source"] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_LEAD: Record<Group, string> = {
  Authorization: "Who can make the program move funds, and what exactly a signature allows.",
  Conservation: "What a successful instruction does to balances: nothing appears, nothing vanishes, rent stays.",
  Lifecycle: "Opening, rotating keys, closing: the order of a vault's life.",
  "WOTS+": "The one-time hash signature itself, as specified in Lean.",
  "Program source": "Properties of the program's SolanaM source, the code lean-svm compiles to sBPF, under lean-svm's model of the runtime. The compiler itself is trusted.",
};

const BY_NAME: Record<string, Group> = {
  withdraw_requires_owner_signer: "Authorization",
  withdraw_requires_valid_wots: "Authorization",
  close_requires_both: "Authorization",
  no_admin_path: "Authorization",
  public_owner_key_cannot_move_funds: "Authorization",
  apply_unauthorized: "Authorization",
  hashAuthorized_of_ok: "Authorization",
  intent_binds_transfer: "Authorization",
  intent_binds_token_transfer: "Authorization",
  lamports_conserved: "Conservation",
  token_amount_conserved: "Conservation",
  vault_stays_rent_exempt: "Conservation",
  setL_same: "Conservation",
  setL_other: "Conservation",
  setT_same: "Conservation",
  setT_other: "Conservation",
  withdraw_rotates_key: "Lifecycle",
  init_once: "Lifecycle",
  no_reopen: "Lifecycle",
  stepInit_ok: "Lifecycle",
  stepSol_ok: "Lifecycle",
  stepToken_ok: "Lifecycle",
  stepCloseToken_ok: "Lifecycle",
  stepCloseVault_ok: "Lifecycle",
};

export function groupOf(t: Theorem): Group {
  const short = t.name.split(".").pop()!;
  if (t.kind === "Program source") return "Program source";
  if (t.kind.startsWith("WOTS")) return "WOTS+";
  return BY_NAME[short] ?? "Lifecycle";
}

/** The ones the home page shows. */
export const HEADLINE = [
  "public_owner_key_cannot_move_funds",
  "withdraw_requires_valid_wots",
  "withdraw_requires_owner_signer",
  "intent_binds_transfer",
  "withdraw_rotates_key",
  "lamports_conserved",
  "no_admin_path",
  "wots_no_domination",
];

/** Link to the Lean source served by the site: program/Twokey/X.lean → /proofs/source/Twokey/X.lean#L12 */
export function sourceHref(t: Theorem) {
  return `/proofs/source/${t.file.replace(/^program\//, "")}#L${t.line}`;
}
