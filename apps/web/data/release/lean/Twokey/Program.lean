/-
  Twokey.Program

  TWOKEY: a non-custodial Solana vault that moves nothing unless the same transaction carries
  two signatures:

  1. Ed25519: the vault's owner signs the transaction (an ordinary Solana key).
  2. WOTS+: a one-time Winternitz hash signature over an *intent* (what, how much, where to, and
     the hash of the next one-time public key). Only the holder of the post-quantum seed can make it.

  Every withdrawal rotates the one-time key: `key_index += 1`, `pk_hash := intent.next_pk_hash`.

  The parameters, tags and byte layouts here are the ones `Twokey.Spec` defines; the proofs in
  `Twokey.Proofs` are about that specification and about the helpers in this file, and
  `docs/trust-boundaries.mdx` says exactly which is which.

  Written in the part of Lean that lean-svm compiles faithfully: `UInt64` and its like, `SolanaM`
  results, no `Nat` arithmetic, no `Option`/`Except` handed through branches (`make audit`).

  Accounts and instruction data, per instruction (all integers little-endian):

  0 InitVault          [owner: signer, writable] [vault: writable] [system program]
                       data: 0 | vault_id u64 | bump u8 | pk_hash_0 [32]                (42 bytes)
  1 WithdrawSol        [owner: signer] [vault: writable] [destination: writable]
                       data: 1 | amount u64 | next_pk_hash [32] | wots_sig [624]          (665 bytes)
  2 WithdrawToken      [owner: signer] [vault: writable] [vault token account: writable]
                       [destination token account: writable] [mint] [token program]
                       data: 2 | amount u64 | decimals u8 | next_pk_hash [32] | wots_sig (666 bytes)
  3 CloseTokenAccount  [owner: signer] [vault: writable] [vault token account: writable]
                       [destination: writable] [token program]
                       data: 3 | next_pk_hash [32] | wots_sig [624]                        (657 bytes)
  4 CloseVault         [owner: signer] [vault: writable] [destination: writable]
                       data: 4 | next_pk_hash [32] | wots_sig [624]                        (657 bytes)
-/
import LeanSVM

open LeanSVM
open LeanSVM.CPI

namespace Twokey

/-! ## The vault account: 91 bytes, owned by this program, at its PDA `["vault", owner, vault_id]` -/

abbrev offVersion  : UInt64 := 0
abbrev offBump     : UInt64 := 1
abbrev offOwner    : UInt64 := 2
abbrev offVaultId  : UInt64 := 34
abbrev offKeyIndex : UInt64 := 42
abbrev offPkHash   : UInt64 := 50
abbrev offCreated  : UInt64 := 82
abbrev offFlags    : UInt64 := 90
abbrev vaultSize   : UInt64 := 91

abbrev version1   : UInt8 := 1
/-- Set by `CloseVault`: everything above rent was swept and the vault is retired. The account stays
(a tombstone), so nobody can open a vault at this address again with the owner key alone. -/
abbrev flagClosed : UInt8 := 1

/-! ## Instructions -/

abbrev opInit              : UInt8 := 0
abbrev opWithdrawSol       : UInt8 := 1
abbrev opWithdrawToken     : UInt8 := 2
abbrev opCloseTokenAccount : UInt8 := 3
abbrev opCloseVault        : UInt8 := 4

abbrev lenInit          : UInt64 := 42
abbrev lenWithdrawSol   : UInt64 := 665
abbrev lenWithdrawToken : UInt64 := 666
abbrev lenClose         : UInt64 := 657

/-! ## WOTS+ parameters: n = 24 bytes, w = 256 (one digit per byte), 24 + 2 = 26 chains -/

abbrev wotsN      : UInt64 := 24
abbrev wotsChains : UInt64 := 26
abbrev wotsMsgDigits : UInt64 := 24
/-- The last step of a chain: a chain runs from its secret (step 0) to its end (step 255). -/
abbrev wotsSteps  : UInt64 := 255

/-! ## Errors (custom program errors 6000..) -/

abbrev errNotOwner        : UInt64 := 6001
abbrev errNotVault        : UInt64 := 6002
abbrev errAlreadyOpen     : UInt64 := 6003
abbrev errBadAddress      : UInt64 := 6004
abbrev errBadSignature    : UInt64 := 6005
abbrev errBelowRent       : UInt64 := 6006
abbrev errTransferHook    : UInt64 := 6007
abbrev errBadTokenAccount : UInt64 := 6008
abbrev errBadMint         : UInt64 := 6009
abbrev errZeroAmount      : UInt64 := 6010
abbrev errZeroNextKey     : UInt64 := 6011

/-! ## ASCII tags, as little-endian words -/

/-- "TWOKEY/v", the first eight bytes of every tag. -/
abbrev tagHead : UInt64 := 0x762f59454b4f5754
/-- "1/MS" and "G": the rest of "TWOKEY/v1/MSG". -/
abbrev tagMsg4 : UInt32 := 0x534d2f31
abbrev tagMsg1 : UInt8  := 0x47
/-- "1/INTENT": the rest of "TWOKEY/v1/INTENT". -/
abbrev tagIntent8 : UInt64 := 0x544e45544e492f31
/-- "1/" and "F": the rest of "TWOKEY/v1/F". -/
abbrev tagF2 : UInt16 := 0x2f31
abbrev tagF1 : UInt8  := 0x46
/-- "1/PK": the rest of "TWOKEY/v1/PK". -/
abbrev tagPk4 : UInt32 := 0x4b502f31
/-- "vaul" and "t". -/
abbrev seedVault4 : UInt32 := 0x6c756176
abbrev seedVault1 : UInt8  := 0x74
/-- "ProgramDerivedAddress", which Solana hashes last into a program's address. -/
abbrev pdaMarker0 : UInt64 := 0x446d6172676f7250
abbrev pdaMarker1 : UInt64 := 0x6441646576697265
abbrev pdaMarker2 : UInt32 := 0x73657264
abbrev pdaMarker3 : UInt8  := 0x73

/-! ## The work buffer of one authorization (on the stack, 1,112 bytes)

```
  0  "TWOKEY/v1/MSG" (13) ‖ intent (193)                     = message, 206 bytes
 13    intent: "TWOKEY/v1/INTENT" (16) ‖ program (32) ‖ vault (32) ‖ key_index (8) ‖ action (1)
               ‖ asset (32, zero for SOL) ‖ amount (8) ‖ destination (32) ‖ next_pk_hash (32)
208  digest (32): SHA-256 of the message; its first 24 bytes are the 24 message digits
240  F input (109): "TWOKEY/v1/F" (11) ‖ program (32) ‖ vault (32) ‖ key_index (8) ‖ chain (1)
                    ‖ step (1) ‖ x (24)
352  hash output (32)
384  PK input (676): "TWOKEY/v1/PK" (12) ‖ vault (32) ‖ key_index (8) ‖ 26 chain ends (624)
1064 three slice descriptors (48): message, F input, PK input
```
-/

abbrev wIntent  : UInt64 := 13
abbrev msgLen   : UInt64 := 206
abbrev wDigest  : UInt64 := 208
abbrev wF       : UInt64 := 240
abbrev fLen     : UInt64 := 109
abbrev wOut     : UInt64 := 352
abbrev wPk      : UInt64 := 384
abbrev pkLen    : UInt64 := 676
abbrev wSlices  : UInt64 := 1064
abbrev workSize : UInt64 := 1112

/-- Offsets inside the F input. -/
abbrev fChain : UInt64 := 83
abbrev fStep  : UInt64 := 84
abbrev fX     : UInt64 := 85
/-- Offset of the chain ends inside the PK input. -/
abbrev pEnds  : UInt64 := 52

/-! ## Small helpers -/

/-- Copy the 24 bytes of one chain element. -/
@[inline] def copy24 (dst src : Ptr) : SolanaM Unit := do
  storeU64 dst 0  (← loadU64 src 0)
  storeU64 dst 8  (← loadU64 src 8)
  storeU64 dst 16 (← loadU64 src 16)

/-- Are the 32 bytes at `p` all zero? -/
@[noinline] def isZero32 (p : Ptr) : SolanaM Bool := do
  let w0 ← loadU64 p 0
  let w1 ← loadU64 p 8
  let w2 ← loadU64 p 16
  let w3 ← loadU64 p 24
  return (w0 ||| w1 ||| w2 ||| w3) == 0

/-- The next account, which must be a full, distinct one. -/
@[noinline] def nextDistinct (acc : AccountView) : SolanaM AccountView := do
  let next ← AccountView.nextCursor acc
  AccountView.requireNonDup next
  return next

/-- The rent-exempt minimum for an account of `size` bytes, from the Rent sysvar:
`(128 + size) × lamports_per_byte_year × exemption_threshold`, the threshold being 2.0 (or 1.0
once SIMD-0194 is active). Any other threshold is refused rather than guessed. -/
@[noinline] def rentMin (size : UInt64) : SolanaM UInt64 := do
  let buf ← stackAlloc 24
  let rc ← getRent buf
  SolanaM.require (rc == 0) Err.unsupportedSysvar
  let perByteYear ← loadU64 buf 0
  let threshold ← loadU64 buf 8
  let base ← checkedMul64 (size + 128) perByteYear
  if threshold == 0x4000000000000000 then
    checkedMul64 base 2
  else
    SolanaM.require (threshold == 0x3FF0000000000000) Err.unsupportedSysvar
    return base

/-! ## The vault's address -/

/-- Is the address at `key` this program's address for the seeds `["vault", owner, vault_id, bump]`?
That address is the SHA-256 of the seeds, the program's address and "ProgramDerivedAddress", one
after the other. (Solana also requires it to be off the curve. Nothing here depends on that: for an
address on the curve the runtime lets no program sign, so `InitVault` cannot create the account.)

Signing for the address in a CPI is not enough to know it: the runtime passes on signatures the
transaction already has, so a vault at a keypair's address would otherwise be accepted. -/
@[noinline] def isVaultAddress (key ownerKey vaultIdPtr : Ptr) (bump : UInt8) (progId : Ptr) :
    SolanaM Bool := do
  -- "vault" and the bump (8), the marker (24), the hash (32), six slices (96)
  let buf ← stackAlloc 160
  let marker := buf + 8
  let hash := buf + 32
  let slices := buf + 64
  storeU32 buf 0 seedVault4
  storeU8 buf 4 seedVault1
  storeU8 buf 5 bump
  storeU64 marker 0 pdaMarker0
  storeU64 marker 8 pdaMarker1
  storeU32 marker 16 pdaMarker2
  storeU8 marker 20 pdaMarker3
  storeU64 slices 0  buf
  storeU64 slices 8  5
  storeU64 slices 16 ownerKey
  storeU64 slices 24 32
  storeU64 slices 32 vaultIdPtr
  storeU64 slices 40 8
  storeU64 slices 48 (buf + 5)
  storeU64 slices 56 1
  storeU64 slices 64 progId
  storeU64 slices 72 32
  storeU64 slices 80 marker
  storeU64 slices 88 21
  let rc ← sha256 slices 6 hash
  SolanaM.require (rc == 0) rc
  pubkeyEq hash key

/-- Write the vault's four signer seeds `["vault", owner, vault_id, bump]` into `sbuf` (88 bytes:
"vault" 8, four seeds 64, one signer 16) and return the signer array for `sol_invoke_signed_c`. -/
@[inline] def writeVaultSigner (sbuf ownerKey vaultIdPtr bumpPtr : Ptr) : SolanaM Ptr := do
  let seeds := sbuf + 8
  let signers := sbuf + 72
  storeU32 sbuf 0 seedVault4
  storeU8 sbuf 4 seedVault1
  storeU64 seeds 0  sbuf
  storeU64 seeds 8  5
  storeU64 seeds 16 ownerKey
  storeU64 seeds 24 32
  storeU64 seeds 32 vaultIdPtr
  storeU64 seeds 40 8
  storeU64 seeds 48 bumpPtr
  storeU64 seeds 56 1
  storeU64 signers 0 seeds
  storeU64 signers 8 4
  return signers

/-! ## CPIs signed by the vault -/

/-- System program `Allocate(space)` for the vault, signed by its seeds. -/
@[noinline] def vaultAllocate (sysProg vault : AccountView) (ownerKey vaultIdPtr bumpPtr : Ptr) :
    SolanaM Unit := do
  -- 40 instruction + 16 meta + 56 info + 16 data + 88 signer = 216
  let buf ← stackAlloc 216
  let metas := buf + 40
  let infos := buf + 56
  let data  := buf + 112
  let sbuf  := buf + 128
  storeU32 data 0 8
  storeU64 data 4 vaultSize
  writeMeta metas vault 1 1
  writeAccountInfo infos vault
  writeInstruction buf (AccountView.keyPtr sysProg) metas 1 data 12
  let signers ← writeVaultSigner sbuf ownerKey vaultIdPtr bumpPtr
  let rc ← sysInvokeSignedC buf infos 1 signers 1
  SolanaM.require (rc == 0) rc

/-- System program `Assign(program)` for the vault, signed by its seeds. -/
@[noinline] def vaultAssign (sysProg vault : AccountView) (progId ownerKey vaultIdPtr bumpPtr : Ptr) :
    SolanaM Unit := do
  -- 40 instruction + 16 meta + 56 info + 40 data + 88 signer = 240
  let buf ← stackAlloc 240
  let metas := buf + 40
  let infos := buf + 56
  let data  := buf + 112
  let sbuf  := buf + 152
  storeU32 data 0 1
  pubkeyCopy (data + 4) progId
  writeMeta metas vault 1 1
  writeAccountInfo infos vault
  writeInstruction buf (AccountView.keyPtr sysProg) metas 1 data 36
  let signers ← writeVaultSigner sbuf ownerKey vaultIdPtr bumpPtr
  let rc ← sysInvokeSignedC buf infos 1 signers 1
  SolanaM.require (rc == 0) rc

/-- SPL Token / Token-2022 `TransferChecked(amount, decimals)` from the vault's token account,
the vault signing as its authority. `d` is the vault's data (its seeds are read from there). -/
@[noinline] def vaultTransferChecked (tokProg src mint dst vault : AccountView) (amount : UInt64)
    (decimals : UInt8) (d : Ptr) : SolanaM Unit := do
  -- 40 instruction + 64 metas + 224 infos + 16 data + 88 signer = 432
  let buf ← stackAlloc 432
  let metas := buf + 40
  let infos := buf + 104
  let data  := buf + 328
  let sbuf  := buf + 344
  storeU8  data 0 12
  storeU64 data 1 amount
  storeU8  data 9 decimals
  writeMeta metas        src   1 0
  writeMeta (metas + 16) mint  0 0
  writeMeta (metas + 32) dst   1 0
  writeMeta (metas + 48) vault 0 1
  writeAccountInfo infos         src
  writeAccountInfo (infos + 56)  mint
  writeAccountInfo (infos + 112) dst
  writeAccountInfo (infos + 168) vault
  writeInstruction buf (AccountView.keyPtr tokProg) metas 4 data 10
  let signers ← writeVaultSigner sbuf (d + offOwner) (d + offVaultId) (d + offBump)
  let rc ← sysInvokeSignedC buf infos 4 signers 1
  SolanaM.require (rc == 0) rc

/-- SPL Token / Token-2022 `CloseAccount` of the vault's (empty) token account, its rent to `dst`,
the vault signing as its owner. -/
@[noinline] def vaultCloseTokenAccount (tokProg acct dst vault : AccountView) (d : Ptr) :
    SolanaM Unit := do
  -- 40 instruction + 48 metas + 168 infos + 8 data + 88 signer = 352
  let buf ← stackAlloc 352
  let metas := buf + 40
  let infos := buf + 88
  let data  := buf + 256
  let sbuf  := buf + 264
  storeU8 data 0 9
  writeMeta metas        acct  1 0
  writeMeta (metas + 16) dst   1 0
  writeMeta (metas + 32) vault 0 1
  writeAccountInfo infos         acct
  writeAccountInfo (infos + 56)  dst
  writeAccountInfo (infos + 112) vault
  writeInstruction buf (AccountView.keyPtr tokProg) metas 3 data 1
  let signers ← writeVaultSigner sbuf (d + offOwner) (d + offVaultId) (d + offBump)
  let rc ← sysInvokeSignedC buf infos 3 signers 1
  SolanaM.require (rc == 0) rc

/-! ## WOTS+ verification -/

/-- The WOTS+ checksum of the 24 message digits at `m`: `Σ (255 − m_i)`, at most 6,120. -/
def checksumLoop (m : Ptr) (i acc fuel : UInt64) : SolanaM UInt64 := do
  if h : fuel = 0 then
    return acc
  else
    if i < wotsMsgDigits then
      let b ← loadU8 m i
      checksumLoop m (i + 1) (acc + (255 - b.toUInt64)) (fuel - 1)
    else
      return acc
termination_by fuel.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < fuel.toNat := by
    have hne : fuel.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (fuel - 1).toNat < fuel.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)

/-- The digit of chain `i`: a message digit for `i < 24`, then the checksum's high and low bytes. -/
@[inline] def digitAt (m : Ptr) (csum i : UInt64) : SolanaM UInt64 := do
  if i < wotsMsgDigits then
    return (← loadU8 m i).toUInt64
  else if i == wotsMsgDigits then
    return csum >>> 8
  else
    return csum &&& 255

/-- Walk one chain element in the F input `f` from step `j` to the chain's end: at each step write
`j` into the input, hash it, and keep the first 24 bytes of the digest as the new element. -/
def chainLoop (f slice out : Ptr) (j fuel : UInt64) : SolanaM Unit := do
  if h : fuel = 0 then
    return ()
  else
    if j < wotsSteps then
      storeU8 f fStep j.toUInt8
      let rc ← sha256 slice 1 out
      SolanaM.require (rc == 0) rc
      copy24 (f + fX) out
      chainLoop f slice out (j + 1) (fuel - 1)
termination_by fuel.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < fuel.toNat := by
    have hne : fuel.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (fuel - 1).toNat < fuel.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)

/-- Every chain `i` from its signature element (step `d_i`) to its end, the ends collected into the
PK input. -/
def chainsLoop (w sig : Ptr) (csum i fuel : UInt64) : SolanaM Unit := do
  if h : fuel = 0 then
    return ()
  else
    if i < wotsChains then
      let d ← digitAt (w + wDigest) csum i
      let f := w + wF
      storeU8 f fChain i.toUInt8
      copy24 (f + fX) (sig + i * wotsN)
      chainLoop f (w + wSlices + 16) (w + wOut) d (wotsSteps + 1)
      copy24 (w + wPk + pEnds + i * wotsN) (f + fX)
      chainsLoop w sig csum (i + 1) (fuel - 1)
termination_by fuel.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < fuel.toNat := by
    have hne : fuel.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (fuel - 1).toNat < fuel.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)

/-- Lay out the message (with the intent), the F prefix, the PK prefix and the slices in `w`. -/
@[noinline] def buildWork (w progId vaultKey : Ptr) (keyIndex : UInt64) (action : UInt8)
    (assetPtr : Ptr) (amount : UInt64) (destKey nextPtr : Ptr) : SolanaM Unit := do
  -- "TWOKEY/v1/MSG"
  storeU64 w 0 tagHead
  storeU32 w 8 tagMsg4
  storeU8 w 12 tagMsg1
  -- the intent
  let i := w + wIntent
  storeU64 i 0 tagHead
  storeU64 i 8 tagIntent8
  pubkeyCopy (i + 16) progId
  pubkeyCopy (i + 48) vaultKey
  storeU64 i 80 keyIndex
  storeU8 i 88 action
  if assetPtr == 0 then
    storeU64 i 89 0
    storeU64 i 97 0
    storeU64 i 105 0
    storeU64 i 113 0
  else
    pubkeyCopy (i + 89) assetPtr
  storeU64 i 121 amount
  pubkeyCopy (i + 129) destKey
  pubkeyCopy (i + 161) nextPtr
  -- "TWOKEY/v1/F" ‖ program ‖ vault ‖ key index (chain, step and x are written per hash)
  let f := w + wF
  storeU64 f 0 tagHead
  storeU16 f 8 tagF2
  storeU8 f 10 tagF1
  pubkeyCopy (f + 11) progId
  pubkeyCopy (f + 43) vaultKey
  storeU64 f 75 keyIndex
  -- "TWOKEY/v1/PK" ‖ vault ‖ key index (the ends are written by `chainsLoop`)
  let p := w + wPk
  storeU64 p 0 tagHead
  storeU32 p 8 tagPk4
  pubkeyCopy (p + 12) vaultKey
  storeU64 p 44 keyIndex
  -- the three slices
  let sl := w + wSlices
  storeU64 sl 0  w
  storeU64 sl 8  msgLen
  storeU64 sl 16 f
  storeU64 sl 24 fLen
  storeU64 sl 32 p
  storeU64 sl 40 pkLen

/-- Is the WOTS+ signature at `sig` a signature of the message in `w` under the one-time public key
whose hash is at `pkHash`? Hash the message to 24 digits and a 2-digit checksum, walk each chain
from its signature element to its end, and compare the hash of the ends with `pkHash`. -/
@[noinline] def verifyWots (w sig pkHash : Ptr) : SolanaM Bool := do
  let sl := w + wSlices
  let rc ← sha256 sl 1 (w + wDigest)
  SolanaM.require (rc == 0) rc
  let csum ← checksumLoop (w + wDigest) 0 0 wotsMsgDigits
  chainsLoop w sig csum 0 wotsChains
  let rc2 ← sha256 (sl + 32) 1 (w + wOut)
  SolanaM.require (rc2 == 0) rc2
  pubkeyEq (w + wOut) pkHash

/-! ## Checks -/

/-- The owner signed, and `vault` is an open vault of this program's whose recorded owner it is. -/
@[noinline] def checkVault (owner vault : AccountView) (progId : Ptr) : SolanaM Unit := do
  SolanaM.require (← AccountView.isSigner owner) Err.missingRequiredSignature
  SolanaM.require (← AccountView.isWritable vault) Err.invalidAccountData
  SolanaM.require (← pubkeyEq (AccountView.ownerPtr vault) progId) errNotVault
  SolanaM.require ((← AccountView.dataLen vault) == vaultSize) errNotVault
  SolanaM.require ((← AccountView.readDataU8 vault offVersion) == version1) errNotVault
  SolanaM.require
    (← pubkeyEq (AccountView.dataPtr vault + offOwner) (AccountView.keyPtr owner)) errNotOwner

/-- Both signatures: the WOTS+ signature at `sigPtr` must sign the intent made of this program, this
vault, its current key index, `action`, the asset (`0`: SOL), `amount`, the destination and the
next key's hash. The intent is built here from what the instruction will actually do, so a
signature only ever authorizes exactly that. -/
@[noinline] def authorize (vault : AccountView) (progId : Ptr) (action : UInt8) (assetPtr : Ptr)
    (amount : UInt64) (destKey nextPtr sigPtr : Ptr) : SolanaM Unit := do
  SolanaM.require (!(← isZero32 nextPtr)) errZeroNextKey
  let d := AccountView.dataPtr vault
  let w ← stackAlloc workSize
  let k ← loadU64 d offKeyIndex
  buildWork w progId (AccountView.keyPtr vault) k action assetPtr amount destKey nextPtr
  let ok ← verifyWots w sigPtr (d + offPkHash)
  SolanaM.require ok errBadSignature

/-- After a success: the next one-time key. `key_index += 1`, `pk_hash := next_pk_hash`. -/
@[noinline] def rotate (d nextPtr : Ptr) : SolanaM Unit := do
  let k ← loadU64 d offKeyIndex
  let k' ← checkedAdd64 k 1
  storeU64 d offKeyIndex k'
  pubkeyCopy (d + offPkHash) nextPtr

/-- A token account of `tokProg`'s, for the mint at `mintKey`, owned by the vault. -/
@[noinline] def checkVaultTokenAccount (acct vault tokProg : AccountView) (mintKey : Ptr) :
    SolanaM Unit := do
  SolanaM.require (← AccountView.isWritable acct) Err.invalidAccountData
  SolanaM.require
    (← pubkeyEq (AccountView.ownerPtr acct) (AccountView.keyPtr tokProg)) errBadTokenAccount
  SolanaM.require ((← AccountView.dataLen acct) >= 165) errBadTokenAccount
  SolanaM.require (← pubkeyEq (AccountView.dataPtr acct) mintKey) errBadTokenAccount
  SolanaM.require
    (← pubkeyEq (AccountView.dataPtr acct + 32) (AccountView.keyPtr vault)) errBadTokenAccount

/-- Walk a Token-2022 mint's extensions (type u16, length u16, value), from byte 166, and refuse
a transfer hook (type 14) that names a program: v1 does not pass a hook its extra accounts. -/
def hookLoop (d len p fuel : UInt64) : SolanaM Unit := do
  if h : fuel = 0 then
    return ()
  else
    if p + 4 <= len then
      let ty := (← loadU16 d p).toUInt64
      let l := (← loadU16 d (p + 2)).toUInt64
      if ty == 14 then
        -- TransferHook { authority [32], program_id [32] }
        SolanaM.require (l >= 64 && p + 4 + 64 <= len) errBadMint
        SolanaM.require (← isZero32 (d + p + 4 + 32)) errTransferHook
      hookLoop d len (p + 4 + l) (fuel - 1)
termination_by fuel.toNat
decreasing_by
  have h1 : (1 : UInt64).toNat = 1 := rfl
  have hpos : 0 < fuel.toNat := by
    have hne : fuel.toNat ≠ 0 := fun hz => h (UInt64.toNat_inj.mp (by rw [hz]; rfl))
    omega
  change (fuel - 1).toNat < fuel.toNat
  rw [UInt64.toNat_sub_of_le, h1]
  · omega
  · exact UInt64.le_iff_toNat_le.mpr (by rw [h1]; omega)

/-- A mint of `tokProg`'s with no transfer hook. -/
@[noinline] def checkMint (mint tokProg : AccountView) : SolanaM Unit := do
  SolanaM.require
    (← pubkeyEq (AccountView.ownerPtr mint) (AccountView.keyPtr tokProg)) errBadMint
  let len ← AccountView.dataLen mint
  SolanaM.require (len >= 82) errBadMint
  if len > 166 then
    hookLoop (AccountView.dataPtr mint) len 166 64

/-! ## Instructions -/

/-- `InitVault(vault_id, bump, pk_hash_0)`: create the vault at `["vault", owner, vault_id]`, rent
paid by the owner, with key index 0 and the first one-time key's hash. Only once per address. -/
@[noinline] def initVault (a0 : AccountView) (progId ix : Ptr) : SolanaM Unit := do
  let owner := a0
  AccountView.requireNonDup owner
  let vault ← nextDistinct owner
  let sysProg ← nextDistinct vault
  SolanaM.require (← AccountView.isSigner owner) Err.missingRequiredSignature
  SolanaM.require (← AccountView.isWritable owner) Err.invalidAccountData
  SolanaM.require (← AccountView.isWritable vault) Err.invalidAccountData
  checkSystemProg sysProg
  -- only once: the address is still the system program's, with no data
  SolanaM.require (← isZero32 (AccountView.ownerPtr vault)) errAlreadyOpen
  SolanaM.require ((← AccountView.dataLen vault) == 0) errAlreadyOpen
  SolanaM.require (!(← isZero32 (ix + 10))) errZeroNextKey
  let bump ← loadU8 ix 9
  SolanaM.require
    (← isVaultAddress (AccountView.keyPtr vault) (AccountView.keyPtr owner) (ix + 1) bump progId)
    errBadAddress
  -- rent: whatever is already at the address counts (anyone can send lamports to it)
  let minBal ← rentMin vaultSize
  let cur ← AccountView.lamports vault
  if cur < minBal then
    systemTransfer sysProg owner vault (minBal - cur)
  vaultAllocate sysProg vault (AccountView.keyPtr owner) (ix + 1) (ix + 9)
  vaultAssign sysProg vault progId (AccountView.keyPtr owner) (ix + 1) (ix + 9)
  SolanaM.require ((← AccountView.dataLen vault) == vaultSize) errNotVault
  let d := AccountView.dataPtr vault
  storeU8 d offBump bump
  pubkeyCopy (d + offOwner) (AccountView.keyPtr owner)
  storeU64 d offVaultId (← loadU64 ix 1)
  storeU64 d offKeyIndex 0
  pubkeyCopy (d + offPkHash) (ix + 10)
  storeU64 d offCreated (← getClockSlot)
  storeU8 d offFlags 0
  storeU8 d offVersion version1
  log64 0 0 0 0 0

/-- `WithdrawSol(amount, next_pk_hash, wots_sig)`: `amount` lamports to the destination, the vault
keeping its rent-exempt minimum. -/
@[noinline] def withdrawSol (a0 : AccountView) (progId ix : Ptr) : SolanaM Unit := do
  let owner := a0
  AccountView.requireNonDup owner
  let vault ← nextDistinct owner
  let destSlot ← AccountView.nextCursor vault
  -- the destination may be the owner itself (account 0), never the vault
  let dest ← AccountView.resolveDup destSlot 0 owner
  checkVault owner vault progId
  SolanaM.require (← AccountView.isWritable dest) Err.invalidAccountData
  let amount ← loadU64 ix 1
  SolanaM.require (amount != 0) errZeroAmount
  authorize vault progId opWithdrawSol 0 amount (AccountView.keyPtr dest) (ix + 9) (ix + 41)
  let bal ← AccountView.lamports vault
  let minBal ← rentMin vaultSize
  SolanaM.require (bal >= minBal) errBelowRent
  SolanaM.require (amount <= bal - minBal) errBelowRent
  let destBal ← AccountView.lamports dest
  let newDest ← checkedAdd64 destBal amount
  AccountView.setLamports vault (bal - amount)
  AccountView.setLamports dest newDest
  let d := AccountView.dataPtr vault
  let k ← loadU64 d offKeyIndex
  rotate d (ix + 9)
  log64 1 k amount 0 0

/-- `WithdrawToken(amount, decimals, next_pk_hash, wots_sig)`: `TransferChecked` of `amount` from
the vault's token account to the destination token account (SPL Token or Token-2022). -/
@[noinline] def withdrawToken (a0 : AccountView) (progId ix : Ptr) : SolanaM Unit := do
  let owner := a0
  AccountView.requireNonDup owner
  let vault ← nextDistinct owner
  let src ← nextDistinct vault
  let dst ← nextDistinct src
  let mint ← nextDistinct dst
  let tokProg ← nextDistinct mint
  checkVault owner vault progId
  checkTokenOr2022Prog tokProg
  checkVaultTokenAccount src vault tokProg (AccountView.keyPtr mint)
  SolanaM.require (← AccountView.isWritable dst) Err.invalidAccountData
  SolanaM.require
    (← pubkeyEq (AccountView.ownerPtr dst) (AccountView.keyPtr tokProg)) errBadTokenAccount
  checkMint mint tokProg
  let amount ← loadU64 ix 1
  let decimals ← loadU8 ix 9
  SolanaM.require (amount != 0) errZeroAmount
  authorize vault progId opWithdrawToken (AccountView.keyPtr mint) amount
    (AccountView.keyPtr dst) (ix + 10) (ix + 42)
  let d := AccountView.dataPtr vault
  vaultTransferChecked tokProg src mint dst vault amount decimals d
  let k ← loadU64 d offKeyIndex
  rotate d (ix + 10)
  log64 2 k amount 0 0

/-- `CloseTokenAccount(next_pk_hash, wots_sig)`: close the vault's empty token account, its rent to
the destination. The intent names the account's mint as its asset and 0 as its amount. -/
@[noinline] def closeTokenAccount (a0 : AccountView) (progId ix : Ptr) : SolanaM Unit := do
  let owner := a0
  AccountView.requireNonDup owner
  let vault ← nextDistinct owner
  let acct ← nextDistinct vault
  let destSlot ← AccountView.nextCursor acct
  let dest ← AccountView.resolveDup destSlot 0 owner
  let tokProg ← nextDistinct destSlot
  checkVault owner vault progId
  checkTokenOr2022Prog tokProg
  let mintKey := AccountView.dataPtr acct
  checkVaultTokenAccount acct vault tokProg mintKey
  SolanaM.require (← AccountView.isWritable dest) Err.invalidAccountData
  authorize vault progId opCloseTokenAccount mintKey 0 (AccountView.keyPtr dest) (ix + 1) (ix + 33)
  let d := AccountView.dataPtr vault
  let k ← loadU64 d offKeyIndex
  vaultCloseTokenAccount tokProg acct dest vault d
  rotate d (ix + 1)
  log64 3 k 0 0 0

/-- `CloseVault(next_pk_hash, wots_sig)`: every lamport above the rent-exempt minimum to the
destination, and the vault marked closed. The intent's asset and amount are 0 ("everything"), so
nobody can make a signed close fail by sending the vault a few lamports. The account stays as a
tombstone: an address that was a vault never becomes free for someone holding only the owner key. -/
@[noinline] def closeVault (a0 : AccountView) (progId ix : Ptr) : SolanaM Unit := do
  let owner := a0
  AccountView.requireNonDup owner
  let vault ← nextDistinct owner
  let destSlot ← AccountView.nextCursor vault
  let dest ← AccountView.resolveDup destSlot 0 owner
  checkVault owner vault progId
  SolanaM.require (← AccountView.isWritable dest) Err.invalidAccountData
  authorize vault progId opCloseVault 0 0 (AccountView.keyPtr dest) (ix + 1) (ix + 33)
  let bal ← AccountView.lamports vault
  let minBal ← rentMin vaultSize
  SolanaM.require (bal >= minBal) errBelowRent
  let sweep := bal - minBal
  let destBal ← AccountView.lamports dest
  let newDest ← checkedAdd64 destBal sweep
  AccountView.setLamports vault minBal
  AccountView.setLamports dest newDest
  let d := AccountView.dataPtr vault
  let flags ← loadU8 d offFlags
  storeU8 d offFlags (flags ||| flagClosed)
  let k ← loadU64 d offKeyIndex
  rotate d (ix + 1)
  log64 4 k sweep 0 0

/-! ## Entrypoint -/

def entrypoint (input : Ptr) : SolanaM Unit := do
  let (n, a0, ix, progId) ← Input.parseIxOnly input
  SolanaM.require (ix.len >= 1) Err.invalidInstructionData
  let op ← loadU8 ix.ptr 0
  if op == opInit then
    SolanaM.require (n == 3) Err.notEnoughAccountKeys
    SolanaM.require (ix.len == lenInit) Err.invalidInstructionData
    initVault a0 progId ix.ptr
  else if op == opWithdrawSol then
    SolanaM.require (n == 3) Err.notEnoughAccountKeys
    SolanaM.require (ix.len == lenWithdrawSol) Err.invalidInstructionData
    withdrawSol a0 progId ix.ptr
  else if op == opWithdrawToken then
    SolanaM.require (n == 6) Err.notEnoughAccountKeys
    SolanaM.require (ix.len == lenWithdrawToken) Err.invalidInstructionData
    withdrawToken a0 progId ix.ptr
  else if op == opCloseTokenAccount then
    SolanaM.require (n == 5) Err.notEnoughAccountKeys
    SolanaM.require (ix.len == lenClose) Err.invalidInstructionData
    closeTokenAccount a0 progId ix.ptr
  else if op == opCloseVault then
    SolanaM.require (n == 3) Err.notEnoughAccountKeys
    SolanaM.require (ix.len == lenClose) Err.invalidInstructionData
    closeVault a0 progId ix.ptr
  else
    SolanaM.fail Err.invalidInstructionData

end Twokey
