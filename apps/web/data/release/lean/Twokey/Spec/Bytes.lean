/-
  Twokey.Spec.Bytes
  Bytes, the domain tags, little-endian integers and SHA-256 (lean-svm's FIPS 180-4
  implementation, the one its model of `sol_sha256` uses, checked against the NIST vectors).
-/
import LeanSVM.Sha256

namespace Twokey.Spec

abbrev Bytes := List UInt8

def sha256 (b : Bytes) : Bytes := LeanSVM.Sha256.hash b

theorem sha256_length (b : Bytes) : (sha256 b).length = 32 :=
  LeanSVM.Sha256.hash_length b

/-- Eight little-endian bytes. -/
def u64le (v : UInt64) : Bytes :=
  [v.toUInt8, (v >>> 8).toUInt8, (v >>> 16).toUInt8, (v >>> 24).toUInt8,
   (v >>> 32).toUInt8, (v >>> 40).toUInt8, (v >>> 48).toUInt8, (v >>> 56).toUInt8]

theorem u64le_length (v : UInt64) : (u64le v).length = 8 := rfl

/-- "TWOKEY/v1/F" -/
def tagF : Bytes := [0x54, 0x57, 0x4f, 0x4b, 0x45, 0x59, 0x2f, 0x76, 0x31, 0x2f, 0x46]
/-- "TWOKEY/v1/SK" -/
def tagSK : Bytes := [0x54, 0x57, 0x4f, 0x4b, 0x45, 0x59, 0x2f, 0x76, 0x31, 0x2f, 0x53, 0x4b]
/-- "TWOKEY/v1/PK" -/
def tagPK : Bytes := [0x54, 0x57, 0x4f, 0x4b, 0x45, 0x59, 0x2f, 0x76, 0x31, 0x2f, 0x50, 0x4b]
/-- "TWOKEY/v1/MSG" -/
def tagMSG : Bytes := [0x54, 0x57, 0x4f, 0x4b, 0x45, 0x59, 0x2f, 0x76, 0x31, 0x2f, 0x4d, 0x53, 0x47]
/-- "TWOKEY/v1/INTENT" -/
def tagINTENT : Bytes :=
  [0x54, 0x57, 0x4f, 0x4b, 0x45, 0x59, 0x2f, 0x76, 0x31, 0x2f, 0x49, 0x4e, 0x54, 0x45, 0x4e, 0x54]

/-- 32 zero bytes: the "asset" of a SOL intent. -/
def zero32 : Bytes := List.replicate 32 0

end Twokey.Spec
