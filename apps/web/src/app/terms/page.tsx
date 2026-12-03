import type { Metadata } from "next";
import { SectionHead } from "@/components/Brand";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Legal" title="Terms of use" />
      <div className="prose-twokey mt-10">
        <p>Lean Key is open software: a Solana program, a browser extension, a command line tool and this website. Using any of them means you accept these terms.</p>
        <h2>No custody</h2>
        <p>Lean Key never holds your funds or your keys. Vaults are accounts controlled by a program on Solana; only the two keys of a vault can move what is in it. Nobody can recover a vault for you, reverse a transaction, or restore a lost seed.</p>
        <h2>Beta software, no warranty</h2>
        <p>The software is an unaudited beta, provided as is, without warranty of any kind. Some of its properties are formally proven; proofs have stated limits, and software can fail in ways nobody has foreseen. Use amounts you can afford to lose.</p>
        <h2>Your responsibility</h2>
        <p>You are responsible for your wallet, your 24 words, your passwords, the addresses you send to, and for complying with the laws that apply to you.</p>
        <h2>The website</h2>
        <p>The site reads public blockchain data and forwards transactions you have already signed. Numbers shown on it come from the chain, from build artifacts or from cited sources; they may lag or be unavailable.</p>
        <h2>Liability</h2>
        <p>To the extent the law allows, the authors are not liable for any loss arising from the use of Lean Key.</p>
      </div>
    </div>
  );
}
