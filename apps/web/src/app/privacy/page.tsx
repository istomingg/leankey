import type { Metadata } from "next";
import { SectionHead } from "@/components/Brand";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-[900px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Legal" title="Privacy" />
      <div className="prose-twokey mt-10">
        <h2>The website</h2>
        <ul>
          <li>No accounts, no analytics, no tracking cookies, no third-party scripts.</li>
          <li>Requests to the chain go through the site&apos;s RPC proxy, so the RPC provider sees the server, not you. The server sees the addresses you look up and the transactions you send, which are public on Solana anyway. It keeps short-lived per-IP counters for rate limiting and ordinary access logs.</li>
          <li>The SOL price comes from CoinGecko through the server; your browser does not contact CoinGecko.</li>
          <li>Your theme and the last wallet you connected are kept in your browser&apos;s local storage.</li>
        </ul>
        <h2>The extension</h2>
        <ul>
          <li>Your seed and the built-in account are encrypted with your password and stored in the extension&apos;s local storage. They never leave the device.</li>
          <li>The extension talks to the Solana RPC endpoint you choose (by default, the public endpoint of the network) and to CoinGecko for the SOL price. It collects no data and sends nothing anywhere else.</li>
        </ul>
        <h2>The CLI</h2>
        <p>The CLI stores its encrypted seed and settings under ~/.leankey and talks only to the RPC endpoint you use.</p>
      </div>
    </div>
  );
}
