/-
  Twokey.Spec.Machine
  The program as a state machine over one vault address: the checks of Twokey.Program in the same
  order, over abstract accounts (lamports, token accounts, mints with or without a transfer hook).
  The theorems in Twokey.Proofs are about this model and about the WOTS+ specification; the
  compiled program is tested against both (LiteSVM, `make test`, and the vectors), not proven equal
  to them: see docs/trust-boundaries.mdx.

  Modelling choices, stated:
  * Balances are `Nat`. The program uses checked 64-bit arithmetic and fails where a sum would pass
    2^64; Solana's total supply (about 6 × 10^17 lamports) is far below that.
  * The vault's address is abstract (`Env.pda`); `InitVault` compares it with the derivation,
    the program computes that derivation with SHA-256.
  * A token account is its owner, its mint and its amount; the token program's own refusals
    (not enough tokens, a mint mismatch, a non-empty account closed) are one error.
-/
import Twokey.Spec.Wots
import Twokey.Spec.Intent

namespace Twokey.Spec

abbrev Key := Bytes

inductive Err where
  | missingSignature | notOwner | notVault | alreadyOpen | badAddress | badSignature
  | belowRent | transferHook | badTokenAccount | zeroAmount | zeroNextKey
  | invalidAccount | insufficientFunds | tokenProgram | overflow
  deriving DecidableEq, Repr

structure VaultSt where
  owner : Key
  vaultId : UInt64
  keyIndex : UInt64
  pkHash : Bytes
  closed : Bool
  deriving DecidableEq, Repr

structure TokenAcct where
  owner : Key
  mint : Key
  amount : Nat
  deriving DecidableEq, Repr

structure World where
  /-- The vault at the address the instruction names, if it is open. -/
  vault : Option VaultSt
  lamports : Key → Nat
  tokens : Key → Option TokenAcct
  /-- Does this mint have a transfer hook naming a program? -/
  hook : Key → Bool
  rentMin : Nat

structure Env where
  programId : Key
  /-- The vault's address. -/
  addr : Key
  /-- `["vault", owner, vault_id]` → address. -/
  pda : Key → UInt64 → Key

inductive Op where
  | init (vaultId : UInt64) (pk0 : Bytes)
  | withdrawSol (amount : UInt64) (next : Bytes) (sig : List Bytes)
  | withdrawToken (amount : UInt64) (next : Bytes) (sig : List Bytes)
  | closeTokenAccount (next : Bytes) (sig : List Bytes)
  | closeVault (next : Bytes) (sig : List Bytes)

structure Call where
  op : Op
  /-- Account 0, the owner. -/
  owner : Key
  /-- Did account 0 sign the transaction? -/
  signed : Bool
  /-- Where things go: a wallet (SOL, rent) or a token account (tokens). -/
  dest : Key
  /-- The vault's token account (token instructions). -/
  src : Key
  /-- The mint account passed (WithdrawToken). -/
  mint : Key

def ctxOf (e : Env) (v : VaultSt) : KeyCtx :=
  { programId := e.programId, vault := e.addr, keyIndex := v.keyIndex }

def intentOf (e : Env) (v : VaultSt) (action : UInt8) (asset : Bytes) (amount : UInt64)
    (dest next : Bytes) : Intent :=
  { programId := e.programId, vault := e.addr, keyIndex := v.keyIndex, action := action,
    asset := asset, amount := amount, destination := dest, nextPkHash := next }

def setL (f : Key → Nat) (k : Key) (n : Nat) : Key → Nat :=
  fun k' => if k' = k then n else f k'

def setT (f : Key → Option TokenAcct) (k : Key) (t : Option TokenAcct) : Key → Option TokenAcct :=
  fun k' => if k' = k then t else f k'

def rotate (v : VaultSt) (next : Bytes) : VaultSt :=
  { v with keyIndex := v.keyIndex + 1, pkHash := next }

def maxU64 : UInt64 := 0xFFFFFFFFFFFFFFFF

/-- `InitVault(vault_id, pk_hash_0)`. -/
def stepInit (e : Env) (w : World) (c : Call) (vid : UInt64) (pk0 : Bytes) : Except Err World :=
  if c.owner = e.addr then .error .invalidAccount else
  if c.signed = false then .error .missingSignature else
  if w.vault.isSome then .error .alreadyOpen else
  if pk0 = zero32 then .error .zeroNextKey else
  if e.addr ≠ e.pda c.owner vid then .error .badAddress else
  let top := w.rentMin - w.lamports e.addr
  if w.lamports c.owner < top then .error .insufficientFunds else
  .ok { w with
    vault := some { owner := c.owner, vaultId := vid, keyIndex := 0, pkHash := pk0, closed := false },
    lamports := setL (setL w.lamports c.owner (w.lamports c.owner - top)) e.addr (w.lamports e.addr + top) }

/-- `WithdrawSol(amount, next_pk_hash, sig)`. -/
def stepSol (e : Env) (w : World) (c : Call) (amount : UInt64) (next : Bytes) (sig : List Bytes) :
    Except Err World :=
  if c.dest = e.addr then .error .invalidAccount else
  if c.signed = false then .error .missingSignature else
  match w.vault with
  | none => .error .notVault
  | some v =>
    if v.owner ≠ c.owner then .error .notOwner else
    if amount = 0 then .error .zeroAmount else
    if next = zero32 then .error .zeroNextKey else
    if verify (ctxOf e v) (intentOf e v actWithdrawSol zero32 amount c.dest next).encode sig v.pkHash = false
      then .error .badSignature else
    if w.lamports e.addr < w.rentMin then .error .belowRent else
    if amount.toNat > w.lamports e.addr - w.rentMin then .error .belowRent else
    if v.keyIndex = maxU64 then .error .overflow else
    .ok { w with
      lamports := setL (setL w.lamports e.addr (w.lamports e.addr - amount.toNat)) c.dest
        (w.lamports c.dest + amount.toNat),
      vault := some (rotate v next) }

/-- `WithdrawToken(amount, decimals, next_pk_hash, sig)`. -/
def stepToken (e : Env) (w : World) (c : Call) (amount : UInt64) (next : Bytes) (sig : List Bytes) :
    Except Err World :=
  if c.src = e.addr ∨ c.dest = e.addr ∨ c.src = c.dest then .error .invalidAccount else
  if c.signed = false then .error .missingSignature else
  match w.vault with
  | none => .error .notVault
  | some v =>
    if v.owner ≠ c.owner then .error .notOwner else
    match w.tokens c.src, w.tokens c.dest with
    | some s, some d =>
      if s.owner ≠ e.addr ∨ s.mint ≠ c.mint then .error .badTokenAccount else
      if w.hook c.mint = true then .error .transferHook else
      if amount = 0 then .error .zeroAmount else
      if next = zero32 then .error .zeroNextKey else
      if verify (ctxOf e v) (intentOf e v actWithdrawToken c.mint amount c.dest next).encode sig v.pkHash = false
        then .error .badSignature else
      if d.mint ≠ c.mint ∨ s.amount < amount.toNat then .error .tokenProgram else
      if v.keyIndex = maxU64 then .error .overflow else
      .ok { w with
        tokens := setT (setT w.tokens c.src (some { s with amount := s.amount - amount.toNat })) c.dest
          (some { d with amount := d.amount + amount.toNat }),
        vault := some (rotate v next) }
    | _, _ => .error .badTokenAccount

/-- `CloseTokenAccount(next_pk_hash, sig)`. -/
def stepCloseToken (e : Env) (w : World) (c : Call) (next : Bytes) (sig : List Bytes) :
    Except Err World :=
  if c.src = e.addr ∨ c.dest = e.addr ∨ c.src = c.dest then .error .invalidAccount else
  if c.signed = false then .error .missingSignature else
  match w.vault with
  | none => .error .notVault
  | some v =>
    if v.owner ≠ c.owner then .error .notOwner else
    match w.tokens c.src with
    | none => .error .badTokenAccount
    | some s =>
      if s.owner ≠ e.addr then .error .badTokenAccount else
      if next = zero32 then .error .zeroNextKey else
      if verify (ctxOf e v) (intentOf e v actCloseTokenAccount s.mint 0 c.dest next).encode sig v.pkHash = false
        then .error .badSignature else
      if s.amount ≠ 0 then .error .tokenProgram else
      if v.keyIndex = maxU64 then .error .overflow else
      .ok { w with
        tokens := setT w.tokens c.src none,
        lamports := setL (setL w.lamports c.src 0) c.dest (w.lamports c.dest + w.lamports c.src),
        vault := some (rotate v next) }

/-- `CloseVault(next_pk_hash, sig)`: everything above rent to the destination; a tombstone stays. -/
def stepCloseVault (e : Env) (w : World) (c : Call) (next : Bytes) (sig : List Bytes) :
    Except Err World :=
  if c.dest = e.addr then .error .invalidAccount else
  if c.signed = false then .error .missingSignature else
  match w.vault with
  | none => .error .notVault
  | some v =>
    if v.owner ≠ c.owner then .error .notOwner else
    if next = zero32 then .error .zeroNextKey else
    if verify (ctxOf e v) (intentOf e v actCloseVault zero32 0 c.dest next).encode sig v.pkHash = false
      then .error .badSignature else
    if w.lamports e.addr < w.rentMin then .error .belowRent else
    if v.keyIndex = maxU64 then .error .overflow else
    .ok { w with
      lamports := setL (setL w.lamports e.addr w.rentMin) c.dest
        (w.lamports c.dest + (w.lamports e.addr - w.rentMin)),
      vault := some { rotate v next with closed := true } }

def step (e : Env) (w : World) (c : Call) : Except Err World :=
  match c.op with
  | .init vid pk0 => stepInit e w c vid pk0
  | .withdrawSol a n s => stepSol e w c a n s
  | .withdrawToken a n s => stepToken e w c a n s
  | .closeTokenAccount n s => stepCloseToken e w c n s
  | .closeVault n s => stepCloseVault e w c n s

/-- A transaction that fails changes nothing. -/
def apply (e : Env) (w : World) (c : Call) : World :=
  match step e w c with
  | .ok w' => w'
  | .error _ => w

def run (e : Env) : World → List Call → World
  | w, [] => w
  | w, c :: cs => run e (apply e w c) cs

/-- The hash signature a call carries, if any. -/
def Op.sig? : Op → Option (List Bytes)
  | .init _ _ => none
  | .withdrawSol _ _ s => some s
  | .withdrawToken _ _ s => some s
  | .closeTokenAccount _ s => some s
  | .closeVault _ s => some s

/-- The call carries a valid WOTS+ signature, of any intent at all, under the one-time key the
vault holds right now. Without the post-quantum seed nobody can make one (the hash assumption). -/
def HashAuthorized (e : Env) (w : World) (c : Call) : Prop :=
  ∃ v sig i, w.vault = some v ∧ c.op.sig? = some sig ∧
    verify (ctxOf e v) (Intent.encode i) sig v.pkHash = true

/-- No call of a run carries a valid hash signature for the vault's key current when it runs. -/
def NoHashSignature (e : Env) : World → List Call → Prop
  | _, [] => True
  | w, c :: cs => ¬ HashAuthorized e w c ∧ NoHashSignature e (apply e w c) cs

end Twokey.Spec
