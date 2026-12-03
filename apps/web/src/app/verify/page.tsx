import type { Metadata } from "next";
import { SectionHead } from "@/components/Brand";
import { ReleaseVerify } from "@/components/ReleaseVerify";
import { VerifyProgram, VerifyVault } from "@/components/VerifyClient";
import { NETWORK } from "@/lib/server/config";
import { program, releaseKeys } from "@/lib/server/release";

export const metadata: Metadata = { title: "Verify", description: "Check the deployed Lean Key program, any vault and the signed release, in your browser." };

export default function VerifyPage() {
  const prog = program();
  const keys = releaseKeys();
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Don't trust, verify" title="Verify" lead="Each check below runs in your browser: it reads accounts from the chain and hashes them here. The site only forwards the RPC requests." />

      <section className="mt-12 rounded-[14px] border border-line bg-surface p-6 sm:p-8">
        <h2 className="display text-[28px]">The program</h2>
        <p className="mt-2 max-w-[760px] text-[14px] text-muted">
          The bytes deployed on {NETWORK} are hashed and compared with the sha256 of the release build ({prog ? `${prog.bytes.toLocaleString("en-US")} bytes` : "not built"}). To rebuild it yourself: make -C program build, then shasum -a 256 program/build/twokey.so.
        </p>
        <div className="mt-5">
          <VerifyProgram expectedSha256={prog?.sha256 ?? null} expectedBytes={prog?.bytes ?? null} network={NETWORK} />
        </div>
      </section>

      <section className="mt-6 rounded-[14px] border border-line bg-surface p-6 sm:p-8">
        <h2 className="display text-[28px]">A vault</h2>
        <p className="mt-2 max-w-[760px] text-[14px] text-muted">Paste any vault address: its owner, current key, balance and history, decoded from its own account and transactions.</p>
        <div className="mt-5">
          <VerifyVault network={NETWORK} />
        </div>
      </section>

      <section className="mt-6 rounded-[14px] border border-line bg-surface p-6 sm:p-8">
        <h2 className="display text-[28px]">The release</h2>
        <p className="mt-2 max-w-[760px] text-[14px] text-muted">
          The manifest with the hashes of the program, the extension and the CLI is signed with Ed25519 and with ML-DSA-65 (FIPS 204). Both signatures are checked here, against these keys:
        </p>
        <dl className="mono mt-4 space-y-2 text-[11.5px]">
          <div><dt className="inline text-key-a">Ed25519 </dt><dd className="inline break-all">{keys?.ed25519 ?? "—"}</dd></div>
          <div><dt className="inline text-key-b">ML-DSA-65 key sha256 </dt><dd className="inline break-all">{keys?.mldsa65Sha256 ?? "—"}</dd></div>
        </dl>
        <div className="mt-5">
          <ReleaseVerify publishedEd25519={keys?.ed25519 ?? null} publishedMldsa65Sha256={keys?.mldsa65Sha256 ?? null} />
        </div>
      </section>
    </div>
  );
}
