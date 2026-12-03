/-
  Twokey.Proofs.Machine
  The security properties of the TWOKEY state machine (Twokey.Spec.Machine), kernel-checked.
-/
import Twokey.Spec.Machine

namespace Twokey.Proofs
open Twokey.Spec

variable {e : Env} {w w' : World} {c : Call}

/-! ## What a successful step of each instruction means -/

theorem stepInit_ok {vid : UInt64} {pk0 : Bytes} (h : stepInit e w c vid pk0 = .ok w') :
    c.owner ≠ e.addr ∧ c.signed = true ∧ w.vault = none ∧ pk0 ≠ zero32 ∧
    e.addr = e.pda c.owner vid ∧ w.rentMin - w.lamports e.addr ≤ w.lamports c.owner ∧
    w' = { w with
      vault := some { owner := c.owner, vaultId := vid, keyIndex := 0, pkHash := pk0, closed := false },
      lamports := setL (setL w.lamports c.owner (w.lamports c.owner - (w.rentMin - w.lamports e.addr)))
        e.addr (w.lamports e.addr + (w.rentMin - w.lamports e.addr)) } := by
  unfold stepInit at h
  dsimp only at h
  repeat' (split at h)
  all_goals (first | (simp at h; done) | skip)
  rename_i h1 h2 h3 h4 h5 h6
  cases h
  refine ⟨h1, by simpa using h2, by simpa using h3, h4, by simpa using h5, by omega, rfl⟩

theorem stepSol_ok {amount : UInt64} {next : Bytes} {sig : List Bytes}
    (h : stepSol e w c amount next sig = .ok w') :
    c.dest ≠ e.addr ∧ c.signed = true ∧ ∃ v, w.vault = some v ∧ v.owner = c.owner ∧ amount ≠ 0 ∧
      next ≠ zero32 ∧
      verify (ctxOf e v) (intentOf e v actWithdrawSol zero32 amount c.dest next).encode sig v.pkHash = true ∧
      w.rentMin ≤ w.lamports e.addr ∧ amount.toNat ≤ w.lamports e.addr - w.rentMin ∧ v.keyIndex ≠ maxU64 ∧
      w' = { w with
        lamports := setL (setL w.lamports e.addr (w.lamports e.addr - amount.toNat)) c.dest
          (w.lamports c.dest + amount.toNat),
        vault := some (rotate v next) } := by
  unfold stepSol at h
  repeat' (split at h)
  all_goals (first | (simp at h; done) | skip)
  rename_i hd hs _ v hv ho ha hn hver hr1 hr2 hk
  cases h
  exact ⟨hd, by simpa using hs, v, hv, by simpa using ho, ha, hn, by simpa using hver, by omega,
    by omega, hk, rfl⟩

theorem stepToken_ok {amount : UInt64} {next : Bytes} {sig : List Bytes}
    (h : stepToken e w c amount next sig = .ok w') :
    c.src ≠ e.addr ∧ c.dest ≠ e.addr ∧ c.src ≠ c.dest ∧ c.signed = true ∧
    ∃ v s d, w.vault = some v ∧ v.owner = c.owner ∧ w.tokens c.src = some s ∧
      w.tokens c.dest = some d ∧ s.owner = e.addr ∧ s.mint = c.mint ∧ w.hook c.mint = false ∧
      amount ≠ 0 ∧ next ≠ zero32 ∧
      verify (ctxOf e v) (intentOf e v actWithdrawToken c.mint amount c.dest next).encode sig v.pkHash = true ∧
      d.mint = c.mint ∧ amount.toNat ≤ s.amount ∧ v.keyIndex ≠ maxU64 ∧
      w' = { w with
        tokens := setT (setT w.tokens c.src (some { s with amount := s.amount - amount.toNat })) c.dest
          (some { d with amount := d.amount + amount.toNat }),
        vault := some (rotate v next) } := by
  unfold stepToken at h
  repeat' (split at h)
  all_goals (first | (simp at h; done) | skip)
  rename_i hacc hs _ v hv ho _ _ s d hsrc hdst hso hhook ha hn hver hdm hk
  cases h
  simp only [not_or] at hacc hso hdm
  exact ⟨hacc.1, hacc.2.1, hacc.2.2, by simpa using hs, v, s, d, hv, by simpa using ho, hsrc, hdst,
    by simpa using hso.1, by simpa using hso.2, by simpa using hhook, ha, hn, by simpa using hver,
    by simpa using hdm.1, by omega, hk, rfl⟩

theorem stepCloseToken_ok {next : Bytes} {sig : List Bytes}
    (h : stepCloseToken e w c next sig = .ok w') :
    c.src ≠ e.addr ∧ c.dest ≠ e.addr ∧ c.src ≠ c.dest ∧ c.signed = true ∧
    ∃ v s, w.vault = some v ∧ v.owner = c.owner ∧ w.tokens c.src = some s ∧ s.owner = e.addr ∧
      next ≠ zero32 ∧
      verify (ctxOf e v) (intentOf e v actCloseTokenAccount s.mint 0 c.dest next).encode sig v.pkHash = true ∧
      s.amount = 0 ∧ v.keyIndex ≠ maxU64 ∧
      w' = { w with
        tokens := setT w.tokens c.src none,
        lamports := setL (setL w.lamports c.src 0) c.dest (w.lamports c.dest + w.lamports c.src),
        vault := some (rotate v next) } := by
  unfold stepCloseToken at h
  repeat' (split at h)
  all_goals (first | (simp at h; done) | skip)
  rename_i hacc hs _ v hv ho _ s hsrc hso hn hver ham hk
  cases h
  simp only [not_or] at hacc
  exact ⟨hacc.1, hacc.2.1, hacc.2.2, by simpa using hs, v, s, hv, by simpa using ho, hsrc,
    by simpa using hso, hn, by simpa using hver, by simpa using ham, hk, rfl⟩

theorem stepCloseVault_ok {next : Bytes} {sig : List Bytes}
    (h : stepCloseVault e w c next sig = .ok w') :
    c.dest ≠ e.addr ∧ c.signed = true ∧ ∃ v, w.vault = some v ∧ v.owner = c.owner ∧ next ≠ zero32 ∧
      verify (ctxOf e v) (intentOf e v actCloseVault zero32 0 c.dest next).encode sig v.pkHash = true ∧
      w.rentMin ≤ w.lamports e.addr ∧ v.keyIndex ≠ maxU64 ∧
      w' = { w with
        lamports := setL (setL w.lamports e.addr w.rentMin) c.dest
          (w.lamports c.dest + (w.lamports e.addr - w.rentMin)),
        vault := some { rotate v next with closed := true } } := by
  unfold stepCloseVault at h
  repeat' (split at h)
  all_goals (first | (simp at h; done) | skip)
  rename_i hd hs _ v hv ho hn hver hr hk
  cases h
  exact ⟨hd, by simpa using hs, v, hv, by simpa using ho, hn, by simpa using hver, by omega, hk, rfl⟩

/-! ## Helpers on the update functions -/

theorem setL_same (f : Key → Nat) (k : Key) (n : Nat) : setL f k n k = n := by simp [setL]
theorem setL_other (f : Key → Nat) (k k' : Key) (n : Nat) (h : k' ≠ k) : setL f k n k' = f k' := by
  simp [setL, h]
theorem setT_same (f : Key → Option TokenAcct) (k : Key) (t : Option TokenAcct) : setT f k t k = t := by
  simp [setT]
theorem setT_other (f : Key → Option TokenAcct) (k k' : Key) (t : Option TokenAcct) (h : k' ≠ k) :
    setT f k t k' = f k' := by simp [setT, h]

/-- The next key a call names, for the instructions that carry a hash signature. -/
def _root_.Twokey.Spec.Op.next? : Op → Option Bytes
  | .init _ _ => none
  | .withdrawSol _ n _ => some n
  | .withdrawToken _ n _ => some n
  | .closeTokenAccount n _ => some n
  | .closeVault n _ => some n

/-! ## The properties -/

/-- **Owner signature.** Every instruction other than `InitVault` succeeds only when the vault is
open and its recorded owner signed the transaction. -/
theorem withdraw_requires_owner_signer (h : step e w c = .ok w') (hop : c.op.sig? = some sig) :
    c.signed = true ∧ ∃ v, w.vault = some v ∧ v.owner = c.owner := by
  unfold step at h
  cases hc : c.op <;> rw [hc] at h hop <;> simp [Op.sig?] at hop
  · obtain ⟨_, hs, v, hv, ho, _⟩ := stepSol_ok h; exact ⟨hs, v, hv, ho⟩
  · obtain ⟨_, _, _, hs, v, _, _, hv, ho, _⟩ := stepToken_ok h; exact ⟨hs, v, hv, ho⟩
  · obtain ⟨_, _, _, hs, v, _, hv, ho, _⟩ := stepCloseToken_ok h; exact ⟨hs, v, hv, ho⟩
  · obtain ⟨_, hs, v, hv, ho, _⟩ := stepCloseVault_ok h; exact ⟨hs, v, hv, ho⟩

/-- **Hash signature.** Every instruction that moves anything succeeds only when its WOTS+
signature verifies, under the vault's current one-time key, for an intent naming this program,
this vault and the current key index. -/
theorem withdraw_requires_valid_wots (h : step e w c = .ok w') (hop : c.op.sig? = some sig) :
    ∃ v i, w.vault = some v ∧ i.programId = e.programId ∧ i.vault = e.addr ∧
      i.keyIndex = v.keyIndex ∧ verify (ctxOf e v) (Intent.encode i) sig v.pkHash = true := by
  unfold step at h
  cases hc : c.op <;> rw [hc] at h hop <;> simp [Op.sig?] at hop <;> subst hop
  · obtain ⟨_, _, v, hv, _, _, _, hver, _⟩ := stepSol_ok h; exact ⟨v, _, hv, rfl, rfl, rfl, hver⟩
  · obtain ⟨_, _, _, _, v, _, _, hv, _, _, _, _, _, _, _, _, hver, _⟩ := stepToken_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, hver⟩
  · obtain ⟨_, _, _, _, v, _, hv, _, _, _, _, hver, _⟩ := stepCloseToken_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, hver⟩
  · obtain ⟨_, _, v, hv, _, _, hver, _⟩ := stepCloseVault_ok h; exact ⟨v, _, hv, rfl, rfl, rfl, hver⟩

/-- **Rotation.** After every such success the vault holds the next one-time key: its index is one
more and its hash is the one the intent named. The owner never changes. -/
theorem withdraw_rotates_key (h : step e w c = .ok w') (hop : c.op.next? = some next) :
    ∃ v v', w.vault = some v ∧ w'.vault = some v' ∧ v'.keyIndex = v.keyIndex + 1 ∧
      v'.pkHash = next ∧ v'.owner = c.owner ∧ v'.owner = v.owner := by
  unfold step at h
  cases hc : c.op <;> rw [hc] at h hop <;> simp [Op.next?] at hop <;> subst hop
  · obtain ⟨_, _, v, hv, ho, _, _, _, _, _, _, rfl⟩ := stepSol_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, ho, rfl⟩
  · obtain ⟨_, _, _, _, v, _, _, hv, ho, _, _, _, _, _, _, _, _, _, _, _, rfl⟩ := stepToken_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, ho, rfl⟩
  · obtain ⟨_, _, _, _, v, _, hv, ho, _, _, _, _, _, _, rfl⟩ := stepCloseToken_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, ho, rfl⟩
  · obtain ⟨_, _, v, hv, ho, _, _, _, _, rfl⟩ := stepCloseVault_ok h
    exact ⟨v, _, hv, rfl, rfl, rfl, ho, rfl⟩

/-- **The intent is the transfer (SOL).** What moves is exactly the signed intent's amount, from the
vault to the intent's destination, and the intent is a SOL intent. -/
theorem intent_binds_transfer {amount : UInt64} {next : Bytes} {sig : List Bytes}
    (h : step e w c = .ok w') (hop : c.op = .withdrawSol amount next sig) :
    ∃ v, w.vault = some v ∧
      verify (ctxOf e v) (intentOf e v actWithdrawSol zero32 amount c.dest next).encode sig v.pkHash = true ∧
      (intentOf e v actWithdrawSol zero32 amount c.dest next).asset = zero32 ∧
      w'.lamports (intentOf e v actWithdrawSol zero32 amount c.dest next).destination =
        w.lamports c.dest + (intentOf e v actWithdrawSol zero32 amount c.dest next).amount.toNat ∧
      w'.lamports e.addr =
        w.lamports e.addr - (intentOf e v actWithdrawSol zero32 amount c.dest next).amount.toNat := by
  unfold step at h
  rw [hop] at h
  obtain ⟨hd, _, v, hv, _, _, _, hver, _, _, _, rfl⟩ := stepSol_ok h
  refine ⟨v, hv, hver, rfl, ?_, ?_⟩
  · simp [intentOf, setL_same]
  · simp only [intentOf]; rw [setL_other _ _ _ _ (Ne.symm hd), setL_same]

/-- **The intent is the transfer (tokens).** The tokens that move are the intent's amount of the
intent's asset (the mint), from the vault's own token account to the intent's destination. -/
theorem intent_binds_token_transfer {amount : UInt64} {next : Bytes} {sig : List Bytes}
    (h : step e w c = .ok w') (hop : c.op = .withdrawToken amount next sig) :
    ∃ v s d, w.vault = some v ∧ w.tokens c.src = some s ∧ w.tokens c.dest = some d ∧
      verify (ctxOf e v) (intentOf e v actWithdrawToken c.mint amount c.dest next).encode sig v.pkHash = true ∧
      s.owner = e.addr ∧ s.mint = (intentOf e v actWithdrawToken c.mint amount c.dest next).asset ∧
      d.mint = (intentOf e v actWithdrawToken c.mint amount c.dest next).asset ∧
      w'.tokens (intentOf e v actWithdrawToken c.mint amount c.dest next).destination =
        some { d with amount := d.amount + amount.toNat } ∧
      w'.tokens c.src = some { s with amount := s.amount - amount.toNat } := by
  unfold step at h
  rw [hop] at h
  obtain ⟨_, _, hsd, _, v, s, d, hv, _, hsrc, hdst, hso, hsm, _, _, _, hver, hdm, _, _, rfl⟩ := stepToken_ok h
  refine ⟨v, s, d, hv, hsrc, hdst, hver, hso, hsm, hdm, ?_, ?_⟩
  · simp [intentOf, setT_same]
  · simp only; rw [setT_other _ _ _ _ hsd, setT_same]

/-- **Lamports are conserved.** Every successful instruction moves lamports between two distinct
accounts at most: their sum is unchanged and every other account is untouched. -/
theorem lamports_conserved (h : step e w c = .ok w') :
    ∃ a b, a ≠ b ∧ (∀ k, k ≠ a → k ≠ b → w'.lamports k = w.lamports k) ∧
      w'.lamports a + w'.lamports b = w.lamports a + w.lamports b := by
  unfold step at h
  cases hc : c.op <;> rw [hc] at h
  · obtain ⟨ho, _, _, _, _, hfund, rfl⟩ := stepInit_ok h
    refine ⟨c.owner, e.addr, ho, fun k h1 h2 => ?_, ?_⟩
    · simp [setL, h1, h2]
    · simp only; rw [setL_same, setL_other _ _ _ _ ho, setL_same]; omega
  · obtain ⟨hd, _, v, _, _, _, _, _, _, hle, _, rfl⟩ := stepSol_ok h
    refine ⟨e.addr, c.dest, Ne.symm hd, fun k h1 h2 => ?_, ?_⟩
    · simp [setL, h1, h2]
    · simp only; rw [setL_same, setL_other _ _ _ _ (Ne.symm hd), setL_same]
      have := Nat.sub_le (w.lamports e.addr) w.rentMin
      omega
  · obtain ⟨_, hd, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _, rfl⟩ := stepToken_ok h
    exact ⟨e.addr, c.dest, Ne.symm hd, fun _ _ _ => rfl, rfl⟩
  · obtain ⟨_, _, hsd, _, _, _, _, _, _, _, _, _, _, _, rfl⟩ := stepCloseToken_ok h
    refine ⟨c.src, c.dest, hsd, fun k h1 h2 => ?_, ?_⟩
    · simp [setL, h1, h2]
    · simp only; rw [setL_same, setL_other _ _ _ _ hsd, setL_same]; omega
  · obtain ⟨hd, _, v, _, _, _, _, hr, _, rfl⟩ := stepCloseVault_ok h
    refine ⟨e.addr, c.dest, Ne.symm hd, fun k h1 h2 => ?_, ?_⟩
    · simp [setL, h1, h2]
    · simp only; rw [setL_same, setL_other _ _ _ _ (Ne.symm hd), setL_same]; omega

/-- A token account's amount (0 for no account). -/
def amt (w : World) (k : Key) : Nat := ((w.tokens k).map TokenAcct.amount).getD 0

/-- **Tokens are conserved.** Every successful instruction changes at most two token accounts, and
the sum of their amounts stays the same (a closed account held 0). -/
theorem token_amount_conserved (h : step e w c = .ok w') :
    ∃ a b, a ≠ b ∧ (∀ k, k ≠ a → k ≠ b → w'.tokens k = w.tokens k) ∧
      amt w' a + amt w' b = amt w a + amt w b := by
  unfold step at h
  cases hc : c.op <;> rw [hc] at h
  · obtain ⟨ho, _, _, _, _, _, rfl⟩ := stepInit_ok h
    exact ⟨c.owner, e.addr, ho, fun _ _ _ => rfl, rfl⟩
  · obtain ⟨hd, _, _, _, _, _, _, _, _, _, _, _, rfl⟩ := stepSol_ok h
    exact ⟨e.addr, c.dest, Ne.symm hd, fun _ _ _ => rfl, rfl⟩
  · obtain ⟨_, _, hsd, _, v, s, d, _, _, hsrc, hdst, _, _, _, _, _, _, _, hle, _, rfl⟩ := stepToken_ok h
    refine ⟨c.src, c.dest, hsd, fun k h1 h2 => ?_, ?_⟩
    · simp [setT, h1, h2]
    · simp only [amt]
      rw [setT_same, setT_other _ _ _ _ hsd, setT_same, hsrc, hdst]
      simp only [Option.map_some, Option.getD_some]
      omega
  · obtain ⟨_, _, hsd, _, v, s, _, _, hsrc, _, _, _, ham, _, rfl⟩ := stepCloseToken_ok h
    refine ⟨c.src, c.dest, hsd, fun k h1 h2 => ?_, ?_⟩
    · simp [setT, h1]
    · simp only [amt]
      rw [setT_same, setT_other _ _ _ _ (Ne.symm hsd), hsrc]
      simp [ham]
  · obtain ⟨hd, _, _, _, _, _, _, _, _, rfl⟩ := stepCloseVault_ok h
    exact ⟨e.addr, c.dest, Ne.symm hd, fun _ _ _ => rfl, rfl⟩

/-- The vault holds at least its rent-exempt minimum whenever it is open. -/
def RentExempt (e : Env) (w : World) : Prop := w.vault.isSome = true → w.rentMin ≤ w.lamports e.addr

/-- **Rent.** No instruction takes an open vault below its rent-exempt minimum, and opening one
funds it to at least that minimum. -/
theorem vault_stays_rent_exempt (hinv : RentExempt e w) (h : step e w c = .ok w') : RentExempt e w' := by
  intro _
  unfold step at h
  cases hc : c.op <;> rw [hc] at h
  · obtain ⟨ho, _, _, _, _, _, rfl⟩ := stepInit_ok h
    simp only; rw [setL_same]; omega
  · obtain ⟨hd, _, v, hv, _, _, _, _, hr, hle, _, rfl⟩ := stepSol_ok h
    simp only; rw [setL_other _ _ _ _ (Ne.symm hd), setL_same]; omega
  · obtain ⟨_, _, _, _, v, _, _, hv, _, _, _, _, _, _, _, _, _, _, _, _, rfl⟩ := stepToken_ok h
    exact hinv (by simp [hv])
  · obtain ⟨hsa, hda, _, _, v, _, hv, _, _, _, _, _, _, _, rfl⟩ := stepCloseToken_ok h
    simp only
    rw [setL_other _ _ _ _ (Ne.symm hda), setL_other _ _ _ _ (Ne.symm hsa)]
    exact hinv (by simp [hv])
  · obtain ⟨hd, _, v, hv, _, _, _, hr, _, rfl⟩ := stepCloseVault_ok h
    simp only; rw [setL_other _ _ _ _ (Ne.symm hd), setL_same]; exact Nat.le_refl _

/-- **Closing needs both keys.** `CloseVault` succeeds only with the owner's signature and a valid
hash signature of the closing intent. -/
theorem close_requires_both {next : Bytes} {sig : List Bytes} (h : step e w c = .ok w')
    (hop : c.op = .closeVault next sig) :
    c.signed = true ∧ ∃ v, w.vault = some v ∧ v.owner = c.owner ∧
      verify (ctxOf e v) (intentOf e v actCloseVault zero32 0 c.dest next).encode sig v.pkHash = true := by
  unfold step at h
  rw [hop] at h
  obtain ⟨_, hs, v, hv, ho, _, hver, _⟩ := stepCloseVault_ok h
  exact ⟨hs, v, hv, ho, hver⟩

/-- **Once.** `InitVault` succeeds only where no vault is open, and the vault it opens belongs to
the signer whose address derivation it is. -/
theorem init_once {vid : UInt64} {pk0 : Bytes} (h : step e w c = .ok w') (hop : c.op = .init vid pk0) :
    w.vault = none ∧ c.signed = true ∧ e.addr = e.pda c.owner vid ∧
      w'.vault = some { owner := c.owner, vaultId := vid, keyIndex := 0, pkHash := pk0, closed := false } := by
  unfold step at h
  rw [hop] at h
  obtain ⟨_, hs, hnone, _, hpda, _, rfl⟩ := stepInit_ok h
  exact ⟨hnone, hs, hpda, rfl⟩

/-- Once a vault is open (closed vaults included: closing leaves a tombstone), it cannot be opened
again, by anyone. -/
theorem no_reopen {vid : UInt64} {pk0 : Bytes} (hv : w.vault.isSome = true) (hop : c.op = .init vid pk0) :
    ∃ err, step e w c = .error err := by
  cases h : step e w c with
  | error err => exact ⟨err, rfl⟩
  | ok w' =>
    have := (init_once h hop).1
    simp [this] at hv

/-- An instruction with a hash signature succeeds only when that signature is valid for the vault's
current key. -/
theorem hashAuthorized_of_ok (h : step e w c = .ok w') (hop : c.op.sig? = some sig) :
    HashAuthorized e w c := by
  obtain ⟨v, i, hv, _, _, _, hver⟩ := withdraw_requires_valid_wots h hop
  exact ⟨v, sig, i, hv, hop, hver⟩

/-- **No admin path.** Every successful instruction is either the opening of an unopened vault by
its owner, or carries both the owner's signature and a valid hash signature for the vault's current
key. There is no other way to change anything. -/
theorem no_admin_path (h : step e w c = .ok w') :
    (∃ vid pk0, c.op = .init vid pk0 ∧ w.vault = none ∧ c.signed = true ∧ e.addr = e.pda c.owner vid) ∨
    (c.signed = true ∧ (∃ v, w.vault = some v ∧ v.owner = c.owner) ∧ HashAuthorized e w c) := by
  cases hop : c.op with
  | init vid pk0 =>
    obtain ⟨hn, hs, hpda, _⟩ := init_once h hop
    exact Or.inl ⟨vid, pk0, rfl, hn, hs, hpda⟩
  | withdrawSol a n s =>
    have hs : c.op.sig? = some s := by simp [hop, Op.sig?]
    exact Or.inr ⟨(withdraw_requires_owner_signer h hs).1, (withdraw_requires_owner_signer h hs).2,
      hashAuthorized_of_ok h hs⟩
  | withdrawToken a n s =>
    have hs : c.op.sig? = some s := by simp [hop, Op.sig?]
    exact Or.inr ⟨(withdraw_requires_owner_signer h hs).1, (withdraw_requires_owner_signer h hs).2,
      hashAuthorized_of_ok h hs⟩
  | closeTokenAccount n s =>
    have hs : c.op.sig? = some s := by simp [hop, Op.sig?]
    exact Or.inr ⟨(withdraw_requires_owner_signer h hs).1, (withdraw_requires_owner_signer h hs).2,
      hashAuthorized_of_ok h hs⟩
  | closeVault n s =>
    have hs : c.op.sig? = some s := by simp [hop, Op.sig?]
    exact Or.inr ⟨(withdraw_requires_owner_signer h hs).1, (withdraw_requires_owner_signer h hs).2,
      hashAuthorized_of_ok h hs⟩

/-- With a vault open, a call without a valid hash signature changes nothing at all. -/
theorem apply_unauthorized (hv : w.vault.isSome = true) (hno : ¬ HashAuthorized e w c) :
    apply e w c = w := by
  unfold apply
  cases h : step e w c with
  | error _ => rfl
  | ok w' =>
    exfalso
    rcases no_admin_path h with ⟨_, _, _, hn, _⟩ | ⟨_, _, ha⟩
    · simp [hn] at hv
    · exact hno ha

/-- **The owner's wallet key alone moves nothing.** Take any sequence of instructions, signed by
anyone, the vault's owner key included (a drainer holding it, or a quantum computer that recovered
it, or the Open Key Challenge where it is public). If none of them carries a valid WOTS+ signature
for the vault's one-time key current when it runs, the world is exactly as before: not a lamport,
not a token, not the key moves, so nothing is stolen and the vault is not locked. -/
theorem public_owner_key_cannot_move_funds :
    ∀ (calls : List Call) (w : World), w.vault.isSome = true → NoHashSignature e w calls →
      run e w calls = w
  | [], _, _, _ => rfl
  | c :: cs, w, hv, ⟨hno, hrest⟩ => by
    have ha := apply_unauthorized hv hno
    simp only [run]
    rw [ha] at hrest ⊢
    exact public_owner_key_cannot_move_funds cs w hv hrest

end Twokey.Proofs
