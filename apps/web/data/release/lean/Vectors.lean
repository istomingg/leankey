/-
  `lake exe twokey-vectors > build/vectors.json`
  Test vectors computed by the Lean specification (Twokey.Spec): domain tags, little-endian
  integers, intents, digits, one-time keys and signatures. The TypeScript signer
  (packages/core/test/vectors.test.ts) and the on-chain verifier (program/tests) are checked
  against these bytes.
-/
import Twokey.Spec.Wots
import Twokey.Spec.Intent

open Twokey.Spec

def hexDigit (n : Nat) : Char := "0123456789abcdef".toList.getD n '0'

def hex (b : Bytes) : String :=
  String.join (b.map fun x => String.ofList [hexDigit (x.toNat / 16), hexDigit (x.toNat % 16)])

def fromHex (s : String) : Bytes :=
  let v (c : Char) : Nat :=
    if '0' ≤ c ∧ c ≤ '9' then c.toNat - '0'.toNat else c.toNat - 'a'.toNat + 10
  let rec go : List Char → Bytes
    | a :: b :: rest => (v a * 16 + v b).toUInt8 :: go rest
    | _ => []
  go s.toList

def q (s : String) : String := "\"" ++ s ++ "\""
def obj (kv : List (String × String)) : String :=
  "{" ++ ", ".intercalate (kv.map fun (k, v) => q k ++ ": " ++ v) ++ "}"
def arr (xs : List String) : String := "[" ++ ", ".intercalate xs ++ "]"
def num (n : Nat) : String := toString n

/-- The localnet program id, TwoKWxqD6kL6ow9bAEZ3Kir9hUFKbocX4LZR4j5R3W6. -/
def programId : Bytes := fromHex "06e70fe07f60caf2e06651c42cbb59615ef7a028e3d0753abe5fb98ecd5dbddf"
/-- Vectors only: bytes 0x00..0x1f. -/
def vaultA : Bytes := (List.range 32).map Nat.toUInt8
/-- Vectors only: SHA-256("TWOKEY vectors seed"). -/
def seedA : Bytes := sha256 ("TWOKEY vectors seed".toUTF8.toList)
def dest : Bytes := (List.range 32).map fun i => (0xa0 + i).toUInt8
def mint : Bytes := (List.range 32).map fun i => (0x40 + i).toUInt8

def ctx (k : UInt64) : KeyCtx := { programId := programId, vault := vaultA, keyIndex := k }

def keyJson (k : UInt64) : String :=
  let c := ctx k
  let ends := publicEnds seedA c
  obj [("key_index", num k.toNat),
       ("secret_0", q (hex (secret seedA c 0))),
       ("secret_25", q (hex (secret seedA c 25))),
       ("end_0", q (hex (ends.getD 0 []))),
       ("end_25", q (hex (ends.getD 25 []))),
       ("pk_hash", q (hex (pkHash c ends)))]

def intentFor (k : UInt64) (action : UInt8) (asset : Bytes) (amount : UInt64) (next : Bytes) : Intent :=
  { programId := programId, vault := vaultA, keyIndex := k, action := action, asset := asset,
    amount := amount, destination := dest, nextPkHash := next }

def intentJson (name : String) (i : Intent) : String :=
  let c := ctx i.keyIndex
  let x := i.encode
  let sig := sign seedA c x
  let pk := pkHash c (publicEnds seedA c)
  obj [("name", q name),
       ("key_index", num i.keyIndex.toNat),
       ("action", num i.action.toNat),
       ("asset", q (hex i.asset)),
       ("amount", q (toString i.amount.toNat)),
       ("destination", q (hex i.destination)),
       ("next_pk_hash", q (hex i.nextPkHash)),
       ("encoded", q (hex x)),
       ("encoded_length", num x.length),
       ("msg_digits", arr ((msgDigits x).map num)),
       ("checksum", num (checksum (msgDigits x))),
       ("digits", arr ((digits x).map num)),
       ("verify_steps", num (verifySteps x)),
       ("signature", q (hex sig.flatten)),
       ("verifies", toString (verify c x sig pk)),
       ("verifies_other_intent", toString (verify c (x ++ [0]) sig pk))]

def main : IO Unit := do
  let pk1 := pkHash (ctx 1) (publicEnds seedA (ctx 1))
  let pk2 := pkHash (ctx 2) (publicEnds seedA (ctx 2))
  let intents := [
    ("withdraw_sol", intentFor 0 actWithdrawSol zero32 1500000000 pk1),
    ("withdraw_token", intentFor 1 actWithdrawToken mint 42000000 pk2),
    ("close_token_account", intentFor 1 actCloseTokenAccount mint 0 pk2),
    ("close_vault", intentFor 1 actCloseVault zero32 0 pk2),
    ("withdraw_sol_max", intentFor 0 actWithdrawSol zero32 0xFFFFFFFFFFFFFFFF pk1)]
  IO.println (obj [
    ("about", q "Computed by the Lean specification Twokey.Spec (program/Vectors.lean). Inputs are for vectors only."),
    ("params", obj [("n", num wotsN), ("w", num 256), ("msg_digits", num msgDigitCount),
      ("chains", num chainCount), ("steps", num chainSteps), ("signature_bytes", num (chainCount * wotsN))]),
    ("tags", obj [("F", q (hex tagF)), ("SK", q (hex tagSK)), ("PK", q (hex tagPK)),
      ("MSG", q (hex tagMSG)), ("INTENT", q (hex tagINTENT))]),
    ("u64le", arr ([0, 1, 255, 256, 1500000000, 0xFFFFFFFFFFFFFFFF].map fun (v : Nat) =>
      obj [("value", q (toString v)), ("bytes", q (hex (u64le v.toUInt64)))])),
    ("sha256_empty", q (hex (sha256 []))),
    ("sha256_abc", q (hex (sha256 "abc".toUTF8.toList))),
    ("program_id", q (hex programId)),
    ("vault", q (hex vaultA)),
    ("seed", q (hex seedA)),
    ("destination", q (hex dest)),
    ("mint", q (hex mint)),
    ("f_example", obj [("chain", num 3), ("step", num 7), ("input", q (hex (List.replicate 24 0x11))),
      ("output", q (hex (F (ctx 0) 3 7 (List.replicate 24 0x11))))]),
    ("keys", arr [keyJson 0, keyJson 1, keyJson 2]),
    ("intents", arr (intents.map fun (n, i) => intentJson n i))])
