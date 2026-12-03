"use client";
/**
 * Browser pieces: detection, the compatibility row under the hero, the install button that knows
 * your browser, and the install cards. Every status comes from the real release and /admin.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import type { BrowserBuild, BrowserId } from "@/lib/browsers";
import { Arrow, CopyButton } from "./ui";

/** Which browser is this? Brave and Arc hide in a Chrome user agent, so check them first. */
export function detectBrowser(): BrowserId | "mobile" {
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return "mobile";
  if ((navigator as unknown as { brave?: unknown }).brave) return "brave";
  if (/Edg\//.test(ua)) return "edge";
  if (/OPR\//.test(ua)) return "opera";
  if (/Firefox\//.test(ua)) return "firefox";
  if (getComputedStyle(document.documentElement).getPropertyValue("--arc-palette-title")) return "arc";
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua)) return "safari";
  return "chrome";
}

export function useBrowser() {
  const [b, setB] = useState<BrowserId | "mobile" | null>(null);
  useEffect(() => setB(detectBrowser()), []);
  return b;
}

export function BrowserLogo(p: { b: Pick<BrowserBuild, "logo" | "name">; size?: number; className?: string }) {
  const s = p.size ?? 28;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={p.b.logo} alt="" width={s} height={s} className={`shrink-0 ${p.className ?? ""}`} style={{ width: s, height: s }} draggable={false} />;
}

/** The row of logos under the hero: each one links to its install guide. */
export function BrowserCompatibility(p: { builds: BrowserBuild[]; size?: number; className?: string; caption?: boolean }) {
  const anyStore = p.builds.some((b) => b.storeUrl);
  return (
    <div className={p.className}>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-3" aria-label="Browsers with a Lean Key build">
        {p.builds.map((b) => (
          <li key={b.id}>
            <Link
              href={`/extension#${b.id}`}
              data-tip={`${b.name} · ${b.file ? b.status.toLowerCase() : "no build yet"}`}
              aria-label={`${b.name}: ${b.file ? b.status : "no build yet"}`}
              className={`group block rounded-full p-1 transition-[transform,filter] duration-300 [transition-timing-function:cubic-bezier(0.2,0.7,0.2,1)] hover:-translate-y-0.5 ${b.file ? "" : "opacity-40"}`}
            >
              <BrowserLogo
                b={b}
                size={p.size ?? 26}
                className="saturate-[0.82] transition-[filter] duration-300 group-hover:saturate-[1.15] group-hover:drop-shadow-[0_6px_8px_rgba(30,50,110,0.22)]"
              />
            </Link>
          </li>
        ))}
      </ul>
      {p.caption !== false && (
        <p className="mt-3 text-[12.5px] text-muted">
          {anyStore ? "Store builds where linked, developer builds elsewhere." : "Developer builds for 7 browsers. Not in any extension store yet."}
        </p>
      )}
    </div>
  );
}

/** "Install for Chrome", with the Chrome logo: the browser you are using, pointed at its guide. */
export function InstallCta(p: { builds: BrowserBuild[]; size?: "md" | "lg"; kind?: "primary" | "accent" | "secondary"; className?: string }) {
  const b = useBrowser();
  const build = b && b !== "mobile" ? p.builds.find((x) => x.id === b && x.file) : undefined;
  const label = build ? `Install for ${build.name}` : b === "mobile" ? "Extension for desktop" : "Install the extension";
  const href = build?.storeUrl ?? (build ? `/extension#${build.id}` : "/extension");
  const cls = `btn btn-${p.kind ?? "primary"} btn-${p.size ?? "lg"} ${p.className ?? ""}`;
  const inner = (
    <>
      <span className="btn-chip">{build ? <BrowserLogo b={build} size={p.size === "md" ? 19 : 22} /> : <ExtensionGlyph />}</span>
      {label}
      <Arrow />
    </>
  );
  return build?.storeUrl ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  );
}

function ExtensionGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" className="shrink-0">
      <path d="M8 3.5a1.75 1.75 0 0 1 3.5 0V5H15v3.5h-1.5a1.75 1.75 0 0 0 0 3.5H15V16H5v-3.5h1.5a1.75 1.75 0 0 0 0-3.5H5V5h3z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

/** The install cards: one per browser, the one you are using first and marked. */
export function BrowserInstallGrid(p: { builds: BrowserBuild[]; version: string | null; builtAt: string | null }) {
  const b = useBrowser();
  const sorted = [...p.builds].sort((x, y) => Number(y.id === b) - Number(x.id === b));
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {sorted.map((x) => (
          <BrowserInstallCard key={x.id} b={x} recommended={x.id === b} />
        ))}
        <ReleaseCard version={p.version} builtAt={p.builtAt} />
      </div>
      <ReleaseDetails builds={p.builds} version={p.version} />
    </div>
  );
}

export function BrowserInstallCard(p: { b: BrowserBuild; recommended?: boolean }) {
  const x = p.b;
  return (
    <article
      id={`card-${x.id}`}
      className="porcelain relative grid grid-cols-[auto_1fr] items-center gap-x-4 p-4 transition-[border-color,box-shadow] duration-300 hover:border-line-strong sm:flex sm:flex-col sm:items-stretch sm:p-5"
      style={p.recommended ? { borderColor: "color-mix(in srgb, var(--key-a-line) 55%, transparent)", boxShadow: "0 0 0 4px color-mix(in srgb, var(--key-a-line) 9%, transparent), var(--shadow-2)" } : undefined}
    >
      {p.recommended && <span className="absolute right-4 top-4 rounded-full bg-key-a-line/10 px-2.5 py-1 text-[11px] font-medium text-key-a">Your browser</span>}
      <div className="relative size-12 sm:size-14">
        <div className="absolute inset-0 rounded-[16px] bg-[radial-gradient(circle_at_50%_40%,color-mix(in_srgb,var(--ice)_30%,transparent),transparent_70%)]" aria-hidden="true" />
        <BrowserLogo b={x} size={44} className="relative m-1 size-10 drop-shadow-[0_6px_10px_rgba(30,50,110,0.18)] sm:m-1.5 sm:size-11" />
      </div>
      <div className="min-w-0 pr-20 sm:pr-0">
      <h3 className="text-[17px] font-semibold tracking-[-0.01em] sm:mt-4 sm:text-[18px]">{x.name}</h3>
      <p className="mt-0.5 text-[13px] text-muted sm:mt-1">
        {x.file ? (
          <>
            <span className={x.storeUrl ? "text-key-a" : "text-ink"}>{x.status}</span> · {x.method}
          </>
        ) : (
          "No build yet"
        )}
      </p>
      </div>
      <div className="col-span-2 mt-4 flex items-center justify-between gap-3 sm:mt-auto sm:pt-6">
        {x.storeUrl ? (
          <a href={x.storeUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
            Add to {x.name}
            <Arrow />
          </a>
        ) : x.href ? (
          <a href={x.href} download className={`btn btn-sm ${p.recommended ? "btn-primary" : "btn-secondary"}`}>
            Download
            <span className="mono text-[11px] opacity-70">{x.size}</span>
          </a>
        ) : (
          <span />
        )}
        <Link href={`/extension#${x.id}`} className="draw text-[13px] text-muted hover:text-ink">
          Guide
        </Link>
      </div>
    </article>
  );
}

function ReleaseCard(p: { version: string | null; builtAt: string | null }) {
  return (
    <article className="relative flex flex-col justify-between overflow-hidden rounded-[18px] border border-dashed border-line-strong p-5">
      <div>
        <div className="eyebrow">Release {p.version ?? "—"}</div>
        <p className="mt-3 text-[14px] leading-relaxed text-muted">Every archive is hashed in a manifest signed with Ed25519 and ML-DSA-65. Your browser can check it.</p>
      </div>
      <Link href="/extension#verify" className="draw mt-5 self-start text-[13px] text-key-a">
        Verify the release
      </Link>
      {p.builtAt && <span className="mono mt-2 text-[11px] text-muted">built {p.builtAt.slice(0, 10)}</span>}
    </article>
  );
}

/** The checksums, out of the way until someone wants them. */
export function ReleaseDetails(p: { builds: BrowserBuild[]; version: string | null }) {
  const [open, setOpen] = useState(false);
  const files = p.builds.filter((x, i, all) => x.file && all.findIndex((y) => y.file === x.file) === i);
  return (
    <div className={`mt-5 rounded-[14px] border border-line ${open ? "acc-open" : ""}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[14px]">
        <span>
          <span className="font-medium">Release details</span>
          <span className="ml-2 text-muted">files and sha256 checksums</span>
        </span>
        <PlusMinus open={open} />
      </button>
      <div className="acc-body">
        <div>
          <ul className="divide-y divide-line border-t border-line">
            {files.map((x) => (
              <li key={x.file} className="flex flex-col gap-2 px-5 py-3.5 md:flex-row md:items-center md:gap-6">
                <a href={x.href!} download className="mono draw w-[260px] shrink-0 text-[12px] text-key-a">
                  {x.file}
                </a>
                <span className="mono w-16 shrink-0 text-[12px] text-muted">{x.size}</span>
                <code className="mono min-w-0 flex-1 break-all text-[11px] text-muted">{x.sha256}</code>
                <CopyButton text={x.sha256!} className="self-start md:self-auto" />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line px-5 py-3.5 text-[13px]">
            <a href={`/downloads/${p.version ?? "0.1.0"}/release.json`} className="draw text-key-a">
              release.json (signed)
            </a>
            <Link href="/extension#verify" className="draw text-muted hover:text-ink">
              Verify it in your browser
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PlusMinus(p: { open: boolean }) {
  return (
    <span className="relative inline-block size-5 shrink-0 rounded-full border border-line-strong" aria-hidden="true">
      <span className="absolute left-1/2 top-1/2 h-px w-2.5 -translate-x-1/2 -translate-y-1/2 bg-ink" />
      <span className={`absolute left-1/2 top-1/2 h-2.5 w-px -translate-x-1/2 -translate-y-1/2 bg-ink transition-transform duration-300 ${p.open ? "scale-y-0" : ""}`} />
    </span>
  );
}
