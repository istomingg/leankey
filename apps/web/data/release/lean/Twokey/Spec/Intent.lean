/-
  Twokey.Spec.Intent
  The intent one WOTS+ signature authorizes, 193 bytes. No blockhash: only the Ed25519 signature
  covers it, so the same intent can be re-sent safely.
-/
import Twokey.Spec.Bytes

namespace Twokey.Spec

/-- Actions, as the intent's action byte and the instruction's discriminator. -/
def actWithdrawSol : UInt8 := 1
def actWithdrawToken : UInt8 := 2
def actCloseTokenAccount : UInt8 := 3
def actCloseVault : UInt8 := 4

structure Intent where
  programId : Bytes
  vault : Bytes
  keyIndex : UInt64
  action : UInt8
  /-- 32 zero bytes for SOL, else the mint. -/
  asset : Bytes
  amount : UInt64
  destination : Bytes
  nextPkHash : Bytes

def Intent.encode (i : Intent) : Bytes :=
  tagINTENT ++ i.programId ++ i.vault ++ u64le i.keyIndex ++ [i.action] ++ i.asset
    ++ u64le i.amount ++ i.destination ++ i.nextPkHash

/-- Every address and hash in it is 32 bytes. -/
def Intent.WellFormed (i : Intent) : Prop :=
  i.programId.length = 32 ∧ i.vault.length = 32 ∧ i.asset.length = 32 ∧
  i.destination.length = 32 ∧ i.nextPkHash.length = 32

end Twokey.Spec
