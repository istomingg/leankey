import type { Metadata } from "next";
import Link from "next/link";
import { SectionHead } from "@/components/Brand";
import { BrowserInstallGrid, InstallCta } from "@/components/browsers";
import { browserBuilds } from "@/lib/server/browsers";
import type { BrowserId } from "@/lib/browsers";
import { ReleaseVerify } from "@/components/ReleaseVerify";
import { e2eApp, e2eExtension, extension, release, releaseKeys } from "@/lib/server/release";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "Extension", description: "Install the Lean Key extension in Chrome, Brave, Edge, Firefox, Opera, Arc or Safari." };

const CHROMIUM_STEPS = (page: string, extra?: string) => [
  "Download the zip below and unzip it into a folder you will keep (the browser loads it from there).",
  `Open ${page} in the address bar.`,
  "Turn on Developer mode (top right).",
  "Click Load unpacked and choose the unzipped folder.",
  ...(extra ? [extra] : []),
  "Pin Lean Key from the extensions menu, open it, and set it up in the tab that opens.",
];

export default function ExtensionPage() {
  const ext = extension();
  const rel = release();
  const keys = releaseKeys();
  const s = getSettings();
  const e2e = e2eExtension();
  const appE2e = e2eApp();
  const f = (id: string) => ext?.files.find((x) => x.browser === id) ?? null;
  const builds = browserBuilds();
  const stores: [string, string][] = [
    ["Chrome Web Store", s.storeChrome],
    ["Edge Add-ons", s.storeEdge],
    ["Firefox Add-ons", s.storeFirefox],
  ];
  const guides: { id: BrowserId; name: string; file: string; steps: string[] }[] = [
    { id: "chrome", name: "Chrome", file: "chrome", steps: CHROMIUM_STEPS("chrome://extensions") },
    { id: "brave", name: "Brave", file: "chrome", steps: CHROMIUM_STEPS("brave://extensions") },
    { id: "edge", name: "Edge", file: "edge", steps: CHROMIUM_STEPS("edge://extensions", "Edge calls the switch Developer mode too, in the left column.") },
    { id: "opera", name: "Opera", file: "chrome", steps: CHROMIUM_STEPS("opera://extensions") },
    { id: "arc", name: "Arc", file: "chrome", steps: CHROMIUM_STEPS("arc://extensions") },
    {
      id: "firefox",
      name: "Firefox",
      file: "firefox",
      steps: [
        "Firefox installs permanently only extensions signed by Mozilla. Lean Key is not signed or listed yet, so this is a temporary install for testing.",
        "Download the Firefox zip below (Firefox 140 or later).",
        "Open about:debugging#/runtime/this-firefox.",
        "Click Load Temporary Add-on and choose the zip file.",
        "It stays until Firefox restarts. Your encrypted seed is kept in the extension's storage only while the add-on is installed: keep your 24 words.",
      ],
    },
    {
      id: "safari",
      name: "Safari",
      file: "safari-xcode",
      steps: [
        "Safari extensions ship inside a Mac app. Download the Xcode project below and unzip it (Xcode 15 or later, macOS).",
        "Open Lean Key.xcodeproj, choose your team under Signing & Capabilities for both targets, and run the Lean Key scheme.",
        "In Safari, open Settings → Advanced and turn on Show features for web developers; then Develop → Allow Unsigned Extensions if you run without a team.",
        "Enable Lean Key in Settings → Extensions.",
      ],
    },
  ];
  let manifest: { program?: { sha256: string }; proofs?: { sha256: string } } | null = null;
  try {
    manifest = rel ? JSON.parse(rel.payload) : null;
  } catch {}

  return (
    <div className="mx-auto max-w-[1240px] px-5 pt-16 sm:px-8">
      <div className="grid items-end gap-8 lg:grid-cols-[1.2fr_1fr]">
        <SectionHead eyebrow="Browser extension" title="Your second key. One extension." lead="Lean Key keeps the post-quantum keys, shows every request decoded and simulated, signs each key once, and works with any Solana app through the Wallet Standard." />
        <div className="lg:justify-self-end">
          <InstallCta builds={builds} />
          {ext && <p className="mono mt-4 text-[11.5px] text-muted">v{ext.version}{e2e ? ` · e2e ${e2e.passed}/${e2e.total} in Chromium` : ""}{appE2e ? ` · ${appE2e.passed}/${appE2e.total} with the site on ${appE2e.network}` : ""}</p>}
        </div>
      </div>

      {stores.some(([, u]) => u) && (
        <div className="mt-8 flex flex-wrap gap-3">
          {stores.filter(([, u]) => u).map(([n, u]) => (
            <a key={n} href={u} target="_blank" rel="noreferrer" className="btn btn-secondary btn-md">{n}</a>
          ))}
        </div>
      )}

      <section className="pt-14">
        <BrowserInstallGrid builds={builds} version={ext?.version ?? null} builtAt={ext?.builtAt ?? null} />
        {ext && <p className="mt-4 text-[13px] text-muted">Safari: {ext.safari}. The Chrome and Edge archives are byte-identical builds of the same code.</p>}
      </section>

      <section className="pt-24">
        <h2 className="display text-[clamp(30px,3.4vw,42px)]">Step by step</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {guides.map((g) => {
            const x = f(g.file);
            return (
              <div key={g.id} id={g.id} className="porcelain scroll-mt-32 p-6">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="flex items-center gap-3 text-[19px] font-semibold">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/browsers/${g.id}.svg`} alt="" width={28} height={28} className="size-7" />
                    {g.name}
                  </h3>
                  {x && <a className="mono draw text-[12px] text-key-a" href={`/downloads/${ext!.version}/${x.file}`} download>{x.file}</a>}
                </div>
                <ol className="mt-4 list-decimal space-y-2 pl-5 text-[14px] leading-relaxed text-muted marker:text-muted">
                  {g.steps.map((st) => <li key={st}>{st}</li>)}
                </ol>
              </div>
            );
          })}
        </div>
        <p className="mt-6 max-w-[760px] text-[14px] text-muted">
          Store listings are prepared but not submitted; store links appear here once the extension is published. After installing, set up the seed in the tab the extension opens, then <Link href="/app" className="underline underline-offset-4">open a vault</Link>.
        </p>
      </section>

      <section id="verify" className="scroll-mt-28 pt-24">
        <h2 className="display text-[clamp(30px,3.4vw,42px)]">Signed release manifest</h2>
        <p className="mt-2 max-w-[760px] text-[15px] text-muted">
          release.json lists the sha256 of the program, every extension archive and every CLI binary, and the hash of proofs.json. It is signed twice: with Ed25519, and with ML-DSA-65, a post-quantum signature standardised as FIPS 204. Your browser checks both.
        </p>
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_1fr]">
          <div className="porcelain p-6">
            <div className="eyebrow">Release keys</div>
            <dl className="mt-4 space-y-4">
              <div>
                <dt className="text-[13px] text-key-a">Ed25519 public key</dt>
                <dd className="mono mt-1 break-all text-[12px]">{keys?.ed25519 ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-key-b">ML-DSA-65 public key (1,952 bytes), sha256</dt>
                <dd className="mono mt-1 break-all text-[12px]">{keys?.mldsa65Sha256 ?? "—"}</dd>
              </div>
              {manifest?.program && (
                <div>
                  <dt className="text-[13px] text-muted">Program sha256 in the manifest</dt>
                  <dd className="mono mt-1 break-all text-[12px]">{manifest.program.sha256}</dd>
                </div>
              )}
            </dl>
            <a href={`/downloads/${ext?.version ?? "0.1.0"}/release.json`} className="draw mt-5 inline-block text-[13px] text-key-a">release.json</a>
          </div>
          <div className="porcelain p-6">
            <ReleaseVerify publishedEd25519={keys?.ed25519 ?? null} publishedMldsa65Sha256={keys?.mldsa65Sha256 ?? null} />
          </div>
        </div>
      </section>
    </div>
  );
}
