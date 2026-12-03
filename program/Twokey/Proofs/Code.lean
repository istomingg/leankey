/-
  Twokey.Proofs.Code
  Theorems about the program's own source (Twokey.Program, the SolanaM code lean-svm compiles into
  the deployed .so), stated on lean-svm's SvmState semantics, not about the abstract model. The
  compiler is trusted: these are not proofs about the sBPF bytes. Every instruction that moves anything runs
  `checkVault`, and
  `checkVault` passes only when account 0 signed, the vault account belongs to this program, and the
  owner stored in the vault is account 0's address. The WOTS+ verification in `authorize` is tested
  against the specification byte for byte (`make vectors`, LiteSVM), not proven equal to it.
-/
import Twokey.Program
import LeanSVM.Verify.Specs

namespace Twokey.Proofs.Code
open LeanSVM LeanSVM.CPI Twokey

theorem nextDistinct_state (acc : AccountView) (s s' : SvmState) (x : AccountView)
    (h : nextDistinct acc s = .ok x s') : s' = s := by
  unfold nextDistinct at h
  obtain ⟨n, s0, hn, h⟩ := bind_ok_elim h
  rw [AccountView.nextCursor_exact] at hn
  cases hn
  obtain ⟨u, s1, hu, h⟩ := bind_ok_elim h
  have := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp hu).2
  subst this
  simp [pure, SolanaM.pure] at h
  exact h.2.symm

/-- What `checkVault` establishes when it passes. -/
def VaultChecked (s : SvmState) (owner vault progId : UInt64) : Prop :=
  s.readU8 (owner + ABI.accIsSignerOffset) ≠ 0 ∧
  Verify.readPubkey s (AccountView.ownerPtr vault) = Verify.readPubkey s progId ∧
  Verify.readPubkey s (AccountView.dataPtr vault + offOwner) = Verify.readPubkey s (AccountView.keyPtr owner)

/-- **`checkVault` in the program's source.** It passes only if the owner account signed, the vault is
owned by this program, and the vault's stored owner is the owner account's address. -/
theorem checkVault_ok {owner vault progId : UInt64} {s s' : SvmState}
    (h : checkVault owner vault progId s = .ok () s') :
    VaultChecked s owner vault progId ∧ s' = s := by
  unfold checkVault at h
  obtain ⟨b1, t1, hb1, k1⟩ := bind_ok_elim h
  simp only [AccountView.isSigner, bind, SolanaM.bind, rawLoadU8, pure, SolanaM.pure, SvmStep.ok.injEq] at hb1
  obtain ⟨rfl, rfl⟩ := hb1
  obtain ⟨_, t2, hr1, k2⟩ := bind_ok_elim k1
  obtain ⟨hsig, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr1
  obtain ⟨b3, t3, hb3, k3⟩ := bind_ok_elim k2
  simp only [AccountView.isWritable, bind, SolanaM.bind, rawLoadU8, pure, SolanaM.pure, SvmStep.ok.injEq] at hb3
  obtain ⟨rfl, rfl⟩ := hb3
  obtain ⟨_, t4, hr3, k4⟩ := bind_ok_elim k3
  obtain ⟨_, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr3
  obtain ⟨b5, t5, hb5, k5⟩ := bind_ok_elim k4
  obtain ⟨rfl, rfl⟩ := (Verify.pubkeyEq_ok_iff _ _ _ _ _).mp hb5
  obtain ⟨_, t6, hr5, k6⟩ := bind_ok_elim k5
  obtain ⟨hprog, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr5
  obtain ⟨b7, t7, hb7, k7⟩ := bind_ok_elim k6
  simp only [AccountView.dataLen, rawLoadU64, SvmStep.ok.injEq] at hb7
  obtain ⟨rfl, rfl⟩ := hb7
  obtain ⟨_, t8, hr7, k8⟩ := bind_ok_elim k7
  obtain ⟨_, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr7
  obtain ⟨b9, t9, hb9, k9⟩ := bind_ok_elim k8
  simp only [AccountView.readDataU8, rawLoadU8, SvmStep.ok.injEq] at hb9
  obtain ⟨rfl, rfl⟩ := hb9
  obtain ⟨_, t10, hr9, k10⟩ := bind_ok_elim k9
  obtain ⟨_, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr9
  obtain ⟨b11, t11, hb11, k11⟩ := bind_ok_elim k10
  obtain ⟨rfl, rfl⟩ := (Verify.pubkeyEq_ok_iff _ _ _ _ _).mp hb11
  obtain ⟨hown, rfl⟩ := (Verify.require_ok_iff _ _ _ _ _).mp k11
  refine ⟨⟨?_, by simpa using hprog, by simpa using hown⟩, rfl⟩
  intro hz
  simp [hz] at hsig

/-- **`WithdrawSol` in the program's source** succeeds only after `checkVault` passed on the state it
started from: the owner signed and the vault is this program's and records that owner. -/
theorem withdrawSol_checks (a0 progId ix : UInt64) (s s' : SvmState)
    (h : withdrawSol a0 progId ix s = .ok () s') : ∃ vault, VaultChecked s a0 vault progId := by
  unfold withdrawSol at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok_elim h
  have e1 := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp h1).2
  subst e1
  obtain ⟨vault, s2, h2, k2⟩ := bind_ok_elim k1
  have e2 := nextDistinct_state _ _ _ _ h2
  subst e2
  obtain ⟨slot, s3, h3, k3⟩ := bind_ok_elim k2
  rw [AccountView.nextCursor_exact] at h3
  cases h3
  obtain ⟨dest, s4, h4, k4⟩ := bind_ok_elim k3
  have e4 := ((AccountView.resolveDup_ok_iff _ _ _ _ _ _ _).mp h4).1
  subst e4
  obtain ⟨_, s5, h5, _⟩ := bind_ok_elim k4
  exact ⟨vault, (checkVault_ok h5).1⟩

/-- **`CloseVault` in the program's source**: the same checks. -/
theorem closeVault_checks (a0 progId ix : UInt64) (s s' : SvmState)
    (h : closeVault a0 progId ix s = .ok () s') : ∃ vault, VaultChecked s a0 vault progId := by
  unfold closeVault at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok_elim h
  have e1 := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp h1).2
  subst e1
  obtain ⟨vault, s2, h2, k2⟩ := bind_ok_elim k1
  have e2 := nextDistinct_state _ _ _ _ h2
  subst e2
  obtain ⟨slot, s3, h3, k3⟩ := bind_ok_elim k2
  rw [AccountView.nextCursor_exact] at h3
  cases h3
  obtain ⟨dest, s4, h4, k4⟩ := bind_ok_elim k3
  have e4 := ((AccountView.resolveDup_ok_iff _ _ _ _ _ _ _).mp h4).1
  subst e4
  obtain ⟨_, s5, h5, _⟩ := bind_ok_elim k4
  exact ⟨vault, (checkVault_ok h5).1⟩

/-- **`WithdrawToken` in the program's source**: the same checks. -/
theorem withdrawToken_checks (a0 progId ix : UInt64) (s s' : SvmState)
    (h : withdrawToken a0 progId ix s = .ok () s') : ∃ vault, VaultChecked s a0 vault progId := by
  unfold withdrawToken at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok_elim h
  have e1 := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp h1).2
  subst e1
  obtain ⟨vault, s2, h2, k2⟩ := bind_ok_elim k1
  have e2 := nextDistinct_state _ _ _ _ h2
  subst e2
  obtain ⟨src, s3, h3, k3⟩ := bind_ok_elim k2
  have e3 := nextDistinct_state _ _ _ _ h3
  subst e3
  obtain ⟨dst, s4, h4, k4⟩ := bind_ok_elim k3
  have e4 := nextDistinct_state _ _ _ _ h4
  subst e4
  obtain ⟨mint, s5, h5, k5⟩ := bind_ok_elim k4
  have e5 := nextDistinct_state _ _ _ _ h5
  subst e5
  obtain ⟨tp, s6, h6, k6⟩ := bind_ok_elim k5
  have e6 := nextDistinct_state _ _ _ _ h6
  subst e6
  obtain ⟨_, s7, h7, _⟩ := bind_ok_elim k6
  exact ⟨vault, (checkVault_ok h7).1⟩

/-- **`CloseTokenAccount` in the program's source**: the same checks. -/
theorem closeTokenAccount_checks (a0 progId ix : UInt64) (s s' : SvmState)
    (h : closeTokenAccount a0 progId ix s = .ok () s') : ∃ vault, VaultChecked s a0 vault progId := by
  unfold closeTokenAccount at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok_elim h
  have e1 := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp h1).2
  subst e1
  obtain ⟨vault, s2, h2, k2⟩ := bind_ok_elim k1
  have e2 := nextDistinct_state _ _ _ _ h2
  subst e2
  obtain ⟨acct, s3, h3, k3⟩ := bind_ok_elim k2
  have e3 := nextDistinct_state _ _ _ _ h3
  subst e3
  obtain ⟨slot, s4, h4, k4⟩ := bind_ok_elim k3
  rw [AccountView.nextCursor_exact] at h4
  cases h4
  obtain ⟨dest, s5, h5, k5⟩ := bind_ok_elim k4
  have e5 := ((AccountView.resolveDup_ok_iff _ _ _ _ _ _ _).mp h5).1
  subst e5
  obtain ⟨tp, s6, h6, k6⟩ := bind_ok_elim k5
  have e6 := nextDistinct_state _ _ _ _ h6
  subst e6
  obtain ⟨_, s7, h7, _⟩ := bind_ok_elim k6
  exact ⟨vault, (checkVault_ok h7).1⟩

/-- **`InitVault` in the program's source** succeeds only if the owner account signed. -/
theorem initVault_requires_signer (a0 progId ix : UInt64) (s s' : SvmState)
    (h : initVault a0 progId ix s = .ok () s') : s.readU8 (a0 + ABI.accIsSignerOffset) ≠ 0 := by
  unfold initVault at h
  obtain ⟨_, s1, h1, k1⟩ := bind_ok_elim h
  have e1 := ((AccountView.requireNonDup_ok_iff _ _ _ _).mp h1).2
  subst e1
  obtain ⟨vault, s2, h2, k2⟩ := bind_ok_elim k1
  have e2 := nextDistinct_state _ _ _ _ h2
  subst e2
  obtain ⟨sp, s3, h3, k3⟩ := bind_ok_elim k2
  have e3 := nextDistinct_state _ _ _ _ h3
  subst e3
  obtain ⟨b, t, hb, k4⟩ := bind_ok_elim k3
  simp only [AccountView.isSigner, bind, SolanaM.bind, rawLoadU8, pure, SolanaM.pure, SvmStep.ok.injEq] at hb
  obtain ⟨rfl, rfl⟩ := hb
  obtain ⟨_, t2, hr, _⟩ := bind_ok_elim k4
  obtain ⟨hsig, _⟩ := (Verify.require_ok_iff _ _ _ _ _).mp hr
  intro hz
  simp [hz] at hsig

end Twokey.Proofs.Code
