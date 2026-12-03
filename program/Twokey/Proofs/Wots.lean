/-
  Twokey.Proofs.Wots
  What is proven about the WOTS+ specification (Twokey.Spec.Wots), by Lean's kernel alone.
-/
import Twokey.Spec.Wots

namespace Twokey.Proofs
open Twokey.Spec

/-- Walking `a + b` steps is walking `a` steps, then `b` more from where that ended. -/
theorem chain_split (c : KeyCtx) (i : Nat) :
    ∀ (a s b : Nat) (x : Bytes), chain c i s (a + b) x = chain c i (s + a) b (chain c i s a x)
  | 0, s, b, x => by simp [chain]
  | a + 1, s, b, x => by
    rw [show a + 1 + b = (a + b) + 1 by omega]
    simp only [chain]
    rw [chain_split c i a (s + 1) b, show s + 1 + a = s + (a + 1) by omega]

theorem getD_map_range {α : Type} (f : Nat → α) (n i : Nat) (d : α) (h : i < n) :
    ((List.range n).map f).getD i d = f i := by
  simp [List.getD_eq_getElem?_getD, List.getElem?_range h]

theorem msgDigits_length (x : Bytes) : (msgDigits x).length = 24 := by
  simp [msgDigits, sha256_length, msgDigitCount]

theorem msgDigits_le (x : Bytes) : ∀ d ∈ msgDigits x, d ≤ 255 := by
  intro d hd
  simp only [msgDigits, List.mem_map] at hd
  obtain ⟨b, _, rfl⟩ := hd
  have := b.toNat_lt
  omega

theorem checksum_le (m : List Nat) : checksum m ≤ 255 * m.length := by
  induction m with
  | nil => simp [checksum]
  | cons a t ih =>
    simp only [checksum, List.map_cons, List.sum_cons, List.length_cons] at *
    omega

theorem checksum_msg_le (x : Bytes) : checksum (msgDigits x) ≤ 6120 := by
  have := checksum_le (msgDigits x)
  rw [msgDigits_length] at this
  omega

/-- Every digit is a byte: 0..255. -/
theorem digits_le (x : Bytes) : ∀ d ∈ digits x, d ≤ 255 := by
  intro d hd
  simp only [digits, List.mem_append, List.mem_cons, List.not_mem_nil, or_false] at hd
  have hc := checksum_msg_le x
  rcases hd with h | h | h
  · exact msgDigits_le x d h
  · omega
  · omega

theorem digits_length (x : Bytes) : (digits x).length = 26 := by
  simp [digits, msgDigits_length]

theorem digitAt_le (x : Bytes) (i : Nat) : digitAt x i ≤ 255 := by
  unfold digitAt
  rw [List.getD_eq_getElem?_getD]
  cases h : (digits x)[i]? with
  | none => simp
  | some d =>
    simp only [Option.getD_some]
    exact digits_le x d (List.mem_of_getElem? h)

/-- A signature walked to the end of its chains gives back the public key. -/
theorem recover_sign (seed : Bytes) (c : KeyCtx) (x : Bytes) :
    recoverEnds c x (sign seed c x) = publicEnds seed c := by
  unfold recoverEnds publicEnds
  apply List.map_congr_left
  intro i hi
  have hi' : i < chainCount := List.mem_range.mp hi
  rw [sign, getD_map_range _ _ _ _ hi']
  have hd := digitAt_le x i
  have hs := chain_split c i (digitAt x i) 0 (chainSteps - digitAt x i) (secret seed c i)
  rw [Nat.zero_add] at hs
  rw [← hs, show digitAt x i + (chainSteps - digitAt x i) = chainSteps by unfold chainSteps; omega]

/-- **Completeness.** An honest signature of any intent verifies under the key it was made with. -/
theorem wots_complete (seed : Bytes) (c : KeyCtx) (x : Bytes) :
    verify c x (sign seed c x) (pkHash c (publicEnds seed c)) = true := by
  simp [verify, recover_sign]

/-- **The cost of verifying.** The verifier hashes `Σ (255 − d_i)` times, which is always
`255 × (⌊checksum / 256⌋ + 2)`: from 510 to 6,375 hashes. The program's compute units follow it. -/
theorem verifySteps_eq (x : Bytes) :
    verifySteps x = 255 * (checksum (msgDigits x) / 256 + 2) := by
  have hc := checksum_msg_le x
  have hsum : ((msgDigits x).map fun d => 255 - d).sum = checksum (msgDigits x) := rfl
  simp only [verifySteps, digits, List.map_append, List.sum_append, List.map_cons, List.map_nil,
    List.sum_cons, List.sum_nil, hsum]
  omega

theorem verifySteps_bounds (x : Bytes) : 510 ≤ verifySteps x ∧ verifySteps x ≤ 6375 := by
  rw [verifySteps_eq]
  have := checksum_msg_le x
  omega

/-! ### Why one signature reveals no other

A signature of digits `D` reveals, on chain `i`, the value at step `D_i`. Anyone can walk forward
from there, so it gives away every value at a step `≥ D_i`, and nothing before (that would take a
preimage of the hash). To sign another intent with digits `D'` from it, a forger needs
`D'_i ≥ D_i` on all 26 chains. The checksum rules that out: -/

/-- Pointwise `≤` on lists of digits, by position. -/
def PointwiseLe (a b : List Nat) : Prop := ∀ i, i < a.length → a.getD i 0 ≤ b.getD i 0

theorem checksum_mono_eq : ∀ (a b : List Nat), a.length = b.length → PointwiseLe a b →
    (∀ d ∈ b, d ≤ 255) → checksum b ≤ checksum a ∧ (checksum b = checksum a → a = b)
  | [], [], _, _, _ => by simp [checksum]
  | [], _ :: _, h, _, _ => by simp at h
  | _ :: _, [], h, _, _ => by simp at h
  | x :: as, y :: bs, hlen, hle, hb => by
    have hxy : x ≤ y := by simpa using hle 0 (by simp)
    have hy : y ≤ 255 := hb y (by simp)
    have htail : PointwiseLe as bs := fun i hi => by
      simpa using hle (i + 1) (by simp; omega)
    have ih := checksum_mono_eq as bs (by simpa using hlen) htail (fun d hd => hb d (by simp [hd]))
    simp only [checksum, List.map_cons, List.sum_cons] at ih ⊢
    refine ⟨by omega, fun heq => ?_⟩
    have h1 : ((bs.map fun d => 255 - d).sum) = ((as.map fun d => 255 - d).sum) := by omega
    have h2 : x = y := by omega
    rw [h2, ih.2 h1]

theorem getD_append_left' (l l' : List Nat) (n : Nat) (h : n < l.length) :
    (l ++ l').getD n 0 = l.getD n 0 := by
  rw [List.getD_eq_getElem?_getD, List.getD_eq_getElem?_getD, List.getElem?_append_left h]

theorem getD_append_right' (l l' : List Nat) (n : Nat) (h : l.length ≤ n) :
    (l ++ l').getD n 0 = l'.getD (n - l.length) 0 := by
  rw [List.getD_eq_getElem?_getD, List.getD_eq_getElem?_getD, List.getElem?_append_right h]

theorem digitAt_msg (x : Bytes) (i : Nat) (h : i < 24) : digitAt x i = (msgDigits x).getD i 0 := by
  unfold digitAt digits
  rw [getD_append_left' _ _ _ (by rw [msgDigits_length]; exact h)]

theorem digitAt_24 (x : Bytes) : digitAt x 24 = checksum (msgDigits x) / 256 := by
  unfold digitAt digits
  rw [getD_append_right' _ _ _ (by rw [msgDigits_length]; omega), msgDigits_length]
  rfl

theorem digitAt_25 (x : Bytes) : digitAt x 25 = checksum (msgDigits x) % 256 := by
  unfold digitAt digits
  rw [getD_append_right' _ _ _ (by rw [msgDigits_length]; omega), msgDigits_length]
  rfl

/-- **No forgery by walking forward.** If two intents have different digits, the second has a
digit strictly below the first's on some chain: a signature of the first never yields one of the
second without inverting the hash. -/
theorem wots_no_domination (x y : Bytes) (h : digits x ≠ digits y) :
    ∃ i, i < chainCount ∧ digitAt y i < digitAt x i := by
  apply Classical.byContradiction
  intro hno
  have hall : ∀ i, i < chainCount → digitAt x i ≤ digitAt y i := fun i hi =>
    Nat.le_of_not_lt fun hlt => hno ⟨i, hi, hlt⟩
  have hpw : PointwiseLe (msgDigits x) (msgDigits y) := by
    intro i hi
    rw [msgDigits_length] at hi
    rw [← digitAt_msg x i hi, ← digitAt_msg y i hi]
    exact hall i (by unfold chainCount; omega)
  have hm := checksum_mono_eq (msgDigits x) (msgDigits y)
    (by rw [msgDigits_length, msgDigits_length]) hpw (msgDigits_le y)
  have h24 := hall 24 (by decide)
  have h25 := hall 25 (by decide)
  rw [digitAt_24, digitAt_24] at h24
  rw [digitAt_25, digitAt_25] at h25
  have hceq : checksum (msgDigits y) = checksum (msgDigits x) := by omega
  have hmeq := hm.2 hceq
  exact h (by simp [digits, hmeq])

end Twokey.Proofs
