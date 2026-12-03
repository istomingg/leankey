"use client";
/**
 * Verifies the release manifest in the browser: both signatures (Ed25519 and ML-DSA-65, FIPS 204)
 * over the exact payload bytes, against the release keys printed on this page.
 */
import { useState } from "react";
import { ed25519 } from "@noble/curves/ed25519.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Check } from "./Brand";
import { Button } from "./ui";

const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

interface Result {
  ed: boolean;
  pq: boolean;
  edKeyMatches: boolean;
  pqKeyMatches: boolean;
  manifest: Record<string, any>;
  ms: number;
}

export function ReleaseVerify(p: { publishedEd25519: string | null; publishedMldsa65Sha256: string | null; onManifest?: (m: Record<string, any>) => void }) {
  const [r, setR] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const t = performance.now();
      const j = await (await fetch("/api/release", { cache: "no-store" })).json();
      const rel = j.release;
      const msg = new TextEncoder().encode(rel.payload);
      const edPub = unhex(rel.signatures.ed25519.publicKey);
      const pqPub = unhex(rel.signatures.mldsa65.publicKey);
      const ed = ed25519.verify(unhex(rel.signatures.ed25519.signature), msg, edPub);
      const pq = ml_dsa65.verify(unhex(rel.signatures.mldsa65.signature), msg, pqPub);
      const manifest = JSON.parse(rel.payload);
      setR({
        ed,
        pq,
        edKeyMatches: !!p.publishedEd25519 && rel.signatures.ed25519.publicKey === p.publishedEd25519,
        pqKeyMatches: !!p.publishedMldsa65Sha256 && hex(sha256(pqPub)) === p.publishedMldsa65Sha256,
        manifest,
        ms: Math.round(performance.now() - t),
      });
      p.onManifest?.(manifest);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Button onClick={run} disabled={busy}>{busy ? "Verifying…" : r ? "Verify again" : "Verify in browser"}</Button>
      {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
      {r && (
        <ul className="mt-5">
          <Check ok={r.ed} detail="over the UTF-8 bytes of the payload">Ed25519 signature is valid</Check>
          <Check ok={r.pq} detail="FIPS 204, @noble/post-quantum">ML-DSA-65 signature is valid</Check>
          <Check ok={r.edKeyMatches} detail={p.publishedEd25519 ?? "no key published"}>The Ed25519 key is the one published on this page</Check>
          <Check ok={r.pqKeyMatches} detail={`sha256 of the ML-DSA-65 public key: ${p.publishedMldsa65Sha256 ?? "none"}`}>The ML-DSA-65 key is the one published on this page</Check>
          <Check ok={null} detail={`version ${r.manifest.version} · ${r.manifest.createdAt} · verified in ${r.ms} ms`}>Manifest</Check>
        </ul>
      )}
    </div>
  );
}
