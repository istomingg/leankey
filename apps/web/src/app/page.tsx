import Link from "next/link";
import type { ReactNode } from "react";
import { AnimatedRings } from "@/components/home/AnimatedRings";
import { LiveStrip } from "@/components/home/LiveStrip";
import { TwoKeys } from "@/components/home/TwoKeys";
import { ExtensionShowcase } from "@/components/home/ExtensionShowcase";
import { HowItWorks } from "@/components/home/HowItWorks";
import { SecurityModel } from "@/components/home/SecurityModel";
import { ChallengePreview } from "@/components/home/ChallengePreview";
import { Verification } from "@/components/home/Verification";
import { Ecosystem } from "@/components/home/Ecosystem";
import { Developers } from "@/components/home/Developers";
import { Faq } from "@/components/home/Faq";
import { FinalCta } from "@/components/home/FinalCta";
import { SectionTransition } from "@/components/home/SectionTransition";
import { BrowserCompatibility, BrowserInstallGrid, InstallCta } from "@/components/browsers";
import { SectionHead } from "@/components/Brand";
import { LinkButton } from "@/components/ui";
import { NETWORK, SITE_URL } from "@/lib/server/config";
import { example, extension, proofs, withdrawCu } from "@/lib/server/release";
import { browserBuilds } from "@/lib/server/browsers";
import { challengeVault } from "@/lib/server/chain";

const faq = (cu: ReturnType<typeof withdrawCu>): { q: string; a: ReactNode }[] => [
  {
    q: "What if I lose the 24 words?",
    a: <>
      They are the only backup of the second key. Without them a vault can never be withdrawn from, by anyone. Write them on paper, keep two copies in two places, and pass the backup quiz before you deposit.{" "}
      <Link className="draw text-ink" href="/docs/recovery">Recovery and safety</Link>
    </>,
  },
  {
    q: "Is Lean Key audited?",
    a: <>
      {NETWORK === "mainnet"
        ? "No. It is an unaudited beta on mainnet: keep at most 10 SOL in a vault. Its core properties are proven in Lean, which is not the same as an audit."
        : `No. It is an unaudited beta, live on ${NETWORK} only. Its core properties are proven in Lean, which is not the same as an audit. If it reaches mainnet, the recommended limit is 10 SOL per vault.`}{" "}
      <Link className="draw text-ink" href="/docs/trust-boundaries">What the proofs do not cover</Link>
    </>,
  },
  {
    q: "Why keep the seed on one device?",
    a: <>Each one-time key must sign exactly one intent. Two copies of the seed could sign two different intents with the same key, and two signatures of one key can reveal enough to forge a third.</>,
  },
  {
    q: "What does it cost?",
    a: <>
      Nothing beyond Solana&apos;s own fees: one signature, and a priority fee if you add one.
      {cu ? <> Checking the hash signature used {cu.min.toLocaleString("en-US")} to {cu.max.toLocaleString("en-US")} compute units per withdrawal in {cu.runs} test runs.</> : null}
    </>,
  },
  { q: "Does the server ever see my keys?", a: <>No. Keys live in your wallet and in the Lean Key extension or CLI, encrypted with your password. The site only reads the chain and forwards transactions you have already signed.</> },
  { q: "Which tokens can a vault hold?", a: <>SOL, SPL Token and Token-2022 tokens. Mints with a transfer hook are refused, because a hook could run code the intent does not describe.</> },
];

function Section(p: { id?: string; eyebrow: string; title: ReactNode; lead?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={p.id} className={`mx-auto max-w-[1240px] scroll-mt-24 px-5 sm:px-8 ${p.className ?? "pt-28 lg:pt-36"}`}>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead eyebrow={p.eyebrow} title={p.title} lead={p.lead} />
        {p.action}
      </div>
      <div className="mt-12">{p.children}</div>
    </section>
  );
}

export default function Home() {
  const p = proofs();
  const ext = extension();
  const builds = browserBuilds();
  const send = example("send");
  const sendLine = send?.output.split("\n").find((l) => l.startsWith("sent ")) ?? null;
  const host = new URL(SITE_URL).host;
  const net = NETWORK.charAt(0).toUpperCase() + NETWORK.slice(1);

  return (
    <>
      {/* 1 · hero */}
      <section className="relative overflow-hidden">
        <div className="grid-dots fade-edges pointer-events-none absolute inset-y-0 right-[-6%] w-[62%]" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-[1240px] items-center gap-12 px-5 pb-16 pt-12 sm:px-8 lg:min-h-[calc(100svh-69px)] lg:grid-cols-[1fr_1fr] lg:gap-12 lg:py-12">
          <div className="max-w-[580px]">
            <Link href="/security" className="tag transition-colors hover:bg-key-a-line/15">
              {NETWORK === "mainnet" ? "Mainnet" : `Live on ${net}`} · Unaudited beta
            </Link>
            <h1 className="display mt-7 whitespace-nowrap text-[clamp(42px,10.5vw,76px)] leading-[1.02] lg:text-[clamp(50px,4.9vw,74px)]">
              Two keys.
              <br />
              One vault.
              <br />
              <span className="optical-text">Nothing to steal.</span>
            </h1>
            <p className="mt-7 max-w-[480px] text-[18.5px] leading-[1.6] text-muted">
              Every withdrawal needs <span className="font-semibold text-key-a">your wallet</span> and <span className="font-semibold text-key-a">a one-time post-quantum key</span>. Steal one, and you still have nothing. The rules are <span className="font-semibold text-key-a">proven in Lean</span>.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <InstallCta builds={builds} />
              <LinkButton href="/app" kind="secondary" size="lg" arrow>
                Open a vault
              </LinkButton>
            </div>
            <BrowserCompatibility builds={builds} className="mt-10" />
          </div>
          <AnimatedRings className="max-w-[600px]" />
        </div>
      </section>

      {/* live numbers */}
      <LiveStrip network={NETWORK} challenge={!!challengeVault()} />

      {/* 2 · the idea */}
      <Section id="why" eyebrow="The idea" title="One key is a single point of failure.">
        <TwoKeys />
      </Section>

      {/* 3 · the extension, in use */}
      <section className="mx-auto max-w-[1240px] px-5 pt-28 sm:px-8 lg:pt-36">
        <div className="grid items-center gap-14 lg:grid-cols-[0.78fr_1.22fr]">
          <div>
            <SectionHead eyebrow="The extension" title="Your second key. One extension." lead="Lean Key holds the one-time keys and asks before every signature." />
            <ul className="mt-8 space-y-4">
              {[
                ["Shows what you sign, decoded", "Action, amount, recipient and key, in plain words."],
                ["Simulates before it signs", "A one-time key is spent only on a transaction that will land."],
                ["Signs each key once", "A journal refuses a second, different intent."],
                ["Works with any Solana app", "Through the Wallet Standard, next to your wallet."],
              ].map(([t, d], i) => (
                <li key={t} className="flex gap-3.5">
                  <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-[11px] font-semibold text-key-a">{i + 1}</span>
                  <span>
                    <span className="block text-[15.5px] font-semibold">{t}</span>
                    <span className="block text-[14px] text-muted">{d}</span>
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <InstallCta builds={builds} size="md" />
              <Link href="/docs/extension" className="draw text-[14px] text-muted hover:text-ink">
                How the extension works
              </Link>
            </div>
          </div>
          <ExtensionShowcase network={NETWORK} host={host} />
        </div>
      </section>

      {/* 4 · mechanism */}
      <Section eyebrow="How a withdrawal works" title="Four steps. Two signatures.">
        <HowItWorks />
      </Section>

      <div className="mx-auto mt-28 max-w-[1240px] px-5 sm:px-8 lg:mt-36">
        <SectionTransition />
      </div>

      {/* 5 · security model and the challenge */}
      <Section
        eyebrow="Security model"
        title="Who can move your funds?"
        className="pt-20 lg:pt-24"
        action={
          <LinkButton href="/docs/threat-model" kind="secondary" arrow>
            Threat model
          </LinkButton>
        }
      >
        <SecurityModel />
        {challengeVault() && (
          <div className="mt-24">
            <SectionHead eyebrow={`Open Key Challenge · ${net}`} title="Here is the owner key. Take the money." lead="A real vault with its owner key published. Without the second key, the program refuses every withdrawal." />
            <div className="mt-10">
              <ChallengePreview network={NETWORK} />
            </div>
          </div>
        )}
      </Section>

      {/* 6 · verification */}
      <Section eyebrow="Formal verification" title="Proven, not promised." lead="The core rules of the program are theorems, checked by Lean's kernel on every build.">
        {p ? <Verification theorems={p.theorems} axioms={p.standardAxioms.length} /> : <p className="text-muted">The proofs file has not been built yet.</p>}
      </Section>

      {/* 7 · install */}
      <Section id="install" eyebrow="Install" title="Security, built into your browser." lead="Pick your browser. Each build is listed with its checksum in a signed release.">
        <BrowserInstallGrid builds={builds} version={ext?.version ?? null} builtAt={ext?.builtAt ?? null} />
        <div className="mt-16">
          <Ecosystem />
        </div>
        <div className="mt-16">
          <Developers site={SITE_URL.replace(/\/$/, "")} lastLine={sendLine ? sendLine.replace(/to \S+ /, "to <to> ") : null} />
        </div>
      </Section>

      {/* 8 · questions */}
      <Section eyebrow="FAQ" title="Before you deposit" action={<LinkButton href="/docs/faq" kind="ghost" arrow>All questions</LinkButton>}>
        <Faq items={faq(withdrawCu())} />
      </Section>

      {/* close */}
      <div className="mx-auto max-w-[1240px] px-5 pt-28 sm:px-8 lg:pt-36">
        <FinalCta>
          <h2 className="display text-[clamp(40px,6vw,80px)] leading-[0.98]">
            Add the <span className="optical-text">second key.</span>
          </h2>
          <p className="mx-auto mt-5 max-w-[460px] text-[17.5px] leading-relaxed text-muted">{NETWORK === "mainnet" ? "Install Lean Key, open a vault, and start with a small amount." : `Install Lean Key, open a vault on ${NETWORK}, and try it with test SOL.`}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <InstallCta builds={builds} />
            <LinkButton href="/docs" kind="secondary" size="lg" arrow>
              Read the docs
            </LinkButton>
          </div>
          <div className="mt-9 flex justify-center">
            <BrowserCompatibility builds={builds} caption={false} />
          </div>
        </FinalCta>
      </div>
    </>
  );
}
