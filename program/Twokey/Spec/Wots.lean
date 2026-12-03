/-
  Twokey.Spec.Wots
  WOTS+ with n = 24 bytes and w = 256: 24 message digits, a 2-digit checksum, 26 chains of 255
  steps each, a tweakable hash bound to the program, the vault, the key index, the chain and the
  step (SPHINCS+-style, against multi-target attacks). This is the specification the on-chain
  verifier (Twokey.Program) and the TypeScript signer (packages/core/src/wots.ts) implement;
  `make vectors` prints its values and both are tested against them byte for byte.
-/
import Twokey.Spec.Bytes

namespace Twokey.Spec

def wotsN : Nat := 24
def msgDigitCount : Nat := 24
def chainCount : Nat := 26
def chainSteps : Nat := 255

/-- What every hash of one one-time key is bound to. -/
structure KeyCtx where
  programId : Bytes
  vault : Bytes
  keyIndex : UInt64

/-- The tweakable hash: `SHA256("TWOKEY/v1/F" ‖ program ‖ vault ‖ k_le ‖ i ‖ j ‖ x)`, first 24 bytes. -/
def F (c : KeyCtx) (i j : Nat) (x : Bytes) : Bytes :=
  (sha256 (tagF ++ c.programId ++ c.vault ++ u64le c.keyIndex ++ [i.toUInt8, j.toUInt8] ++ x)).take wotsN

/-- Walk chain `i`: `n` steps starting at step `s` (step `j` hashes with `j` in its tweak). -/
def chain (c : KeyCtx) (i : Nat) : Nat → Nat → Bytes → Bytes
  | _, 0, x => x
  | s, n + 1, x => chain c i (s + 1) n (F c i s x)

/-- The secret start of chain `i`: `SHA256("TWOKEY/v1/SK" ‖ seed ‖ vault ‖ k_le ‖ i)`, 24 bytes. -/
def secret (seed : Bytes) (c : KeyCtx) (i : Nat) : Bytes :=
  (sha256 (tagSK ++ seed ++ c.vault ++ u64le c.keyIndex ++ [i.toUInt8])).take wotsN

/-- The one-time public key: the end of every chain. -/
def publicEnds (seed : Bytes) (c : KeyCtx) : List Bytes :=
  (List.range chainCount).map fun i => chain c i 0 chainSteps (secret seed c i)

/-- What the vault stores: `SHA256("TWOKEY/v1/PK" ‖ vault ‖ k_le ‖ end_0 ‖ … ‖ end_25)`. -/
def pkHash (c : KeyCtx) (ends : List Bytes) : Bytes :=
  sha256 (tagPK ++ c.vault ++ u64le c.keyIndex ++ ends.flatten)

/-- The 24 message digits: the first 24 bytes of `SHA256("TWOKEY/v1/MSG" ‖ intent)`. -/
def msgDigits (intent : Bytes) : List Nat :=
  ((sha256 (tagMSG ++ intent)).take msgDigitCount).map UInt8.toNat

/-- `Σ (255 − d)`. -/
def checksum (m : List Nat) : Nat :=
  (m.map fun d => 255 - d).sum

/-- All 26 digits: the message digits, then the checksum as two base-256 digits, high first. -/
def digits (intent : Bytes) : List Nat :=
  msgDigits intent ++ [checksum (msgDigits intent) / 256, checksum (msgDigits intent) % 256]

def digitAt (intent : Bytes) (i : Nat) : Nat := (digits intent).getD i 0

/-- The signature: chain `i` walked from its secret for `d_i` steps. -/
def sign (seed : Bytes) (c : KeyCtx) (intent : Bytes) : List Bytes :=
  (List.range chainCount).map fun i => chain c i 0 (digitAt intent i) (secret seed c i)

/-- The ends a signature leads to: element `i` walked from step `d_i` to the end. -/
def recoverEnds (c : KeyCtx) (intent : Bytes) (sig : List Bytes) : List Bytes :=
  (List.range chainCount).map fun i =>
    chain c i (digitAt intent i) (chainSteps - digitAt intent i) (sig.getD i [])

def verify (c : KeyCtx) (intent : Bytes) (sig : List Bytes) (pk : Bytes) : Bool :=
  pkHash c (recoverEnds c intent sig) == pk

/-- How many hashes the verifier computes: `Σ (255 − d_i)` over all 26 digits. -/
def verifySteps (intent : Bytes) : Nat :=
  ((digits intent).map fun d => 255 - d).sum

end Twokey.Spec
