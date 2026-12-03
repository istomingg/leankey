import type { Metadata } from "next";
import Link from "next/link";
import { SectionHead } from "@/components/Brand";
import { getSettings } from "@/lib/server/settings";
import { NETWORK } from "@/lib/server/config";
import { proofs } from "@/lib/server/release";

export const metadata: Metadata = { title: "Security", description: "How Lean Key is secured, what is not covered, and how to report a vulnerability." };

export default function SecurityPage() {
  const s = getSettings();
  const p = proofs();
  const contact = s.securityContact;
  const href = contact ? (contact.includes("@") && !contact.startsWith("http") ? `mailto:${contact}` : contact) : null;
  return (
    <div className="mx-auto max-w-[900px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Security" title="Security" lead="Lean Key is an unaudited beta. Here is what protects your funds, what does not, and how to tell us about a problem." />
      <div className="prose-twokey mt-10">
        <h2>Report a vulnerability</h2>
        {href ? (
          <p>
            Write to <a href={href}>{contact}</a>. Please include the steps to reproduce, the network, and any transaction signatures. Do not test against vaults that are not yours, except the <Link href="/challenge">Open Key Challenge</Link> vault, which is there to be attacked.
          </p>
        ) : (
          <p>A security contact has not been published yet. Until it is, do not disclose a vulnerability publicly; the <Link href="/challenge">Open Key Challenge</Link> vault is open to attack in the meantime.</p>
        )}
        <h2>What protects a vault</h2>
        <ul>
          <li>Every withdrawal needs the owner&apos;s Ed25519 signature and a WOTS+ signature over the exact transfer, made with the vault&apos;s current one-time key. The program checks both, then stores the next key.</li>
          <li>The program has no admin instruction: nobody, including the team, can move funds without both keys. This and {p ? p.theorems.length - 1 : "the other"} other properties are proven in Lean (<Link href="/proofs">Proofs</Link>).</li>
          <li>Keys never leave your device. The server sees addresses and signed transactions, never seeds or private keys.</li>
          <li>The extension shows every request decoded and simulated, signs one intent per key, and locks itself after a few minutes.</li>
        </ul>
        <h2>What does not</h2>
        <ul>
          <li>No external audit has been done.</li>
          <li>The proofs cover the Lean model and the compiled program, not the compiler, the validator, SHA-256 itself, the TypeScript client, the extension or your browser. See <Link href="/docs/trust-boundaries">Trust boundaries</Link>.</li>
          <li>While the program is upgradeable, whoever holds its upgrade authority could replace it. <Link href="/verify">Verify</Link> shows the authority and checks the deployed bytes against the release.</li>
          <li>If your device is compromised while the extension is unlocked, the attacker has both keys.</li>
          <li>Losing the 24 words of the post-quantum seed locks the vault for good.</li>
        </ul>
        <h2>Running on {NETWORK}</h2>
        <p>
          {NETWORK === "mainnet"
            ? `The recommended limit is ${s.mainnetLimitSol} SOL per vault.`
            : `Lean Key currently runs on ${NETWORK}. On mainnet the recommended limit is ${s.mainnetLimitSol} SOL per vault.`}
        </p>
        <p>More detail: <Link href="/docs/threat-model">Threat model</Link> · <Link href="/docs/recovery">Recovery &amp; safety</Link></p>
      </div>
    </div>
  );
}
