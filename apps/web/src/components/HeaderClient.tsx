"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { BrowserBuild } from "@/lib/browsers";
import { useApp } from "./Providers";
import { useCopy } from "./ui";
import { BrowserLogo, InstallCta, useBrowser } from "./browsers";

export const NAV = [
  ["App", "/app"],
  ["Challenge", "/challenge"],
  ["Extension", "/extension"],
  ["Proofs", "/proofs"],
] as const;

export const DOCS_MENU = [
  ["Documentation", "/docs", "Guides, concepts and reference"],
  ["Quickstart", "/docs/quickstart", "A vault in five minutes"],
  ["CLI", "/cli", "The leankey binary"],
  ["Verify", "/verify", "Check the program and any vault"],
  ["Security", "/security", "Threat model and disclosure"],
] as const;

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function NavLinks(p: { className?: string }) {
  const path = usePathname();
  const docsActive = DOCS_MENU.some(([, h]) => isActive(path, h));
  return (
    <nav aria-label="Main" className={p.className}>
      {NAV.map(([label, href]) => (
        <NavItem key={href} href={href} label={label} active={isActive(path, href)} />
      ))}
      <DocsMenu active={docsActive} />
    </nav>
  );
}

function NavItem(p: { href: string; label: string; active: boolean }) {
  return (
    <Link href={p.href} aria-current={p.active ? "page" : undefined} className={`rounded-[8px] px-3 py-2 text-[14.5px] font-medium transition-colors ${p.active ? "bg-key-a-line/10 text-key-a" : "text-ink/80 hover:bg-surface-2 hover:text-ink"}`}>
      {p.label}
    </Link>
  );
}

function DocsMenu(p: { active: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" className={`group relative flex items-center gap-1 rounded-[8px] px-3 py-2 text-[14.5px] font-medium transition-colors ${p.active ? "bg-key-a-line/10 text-key-a" : "text-ink/80 hover:bg-surface-2 hover:text-ink"}`}>
        Docs
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" className={`transition-transform duration-300 ${open ? "rotate-180" : ""}`}>
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div className={`absolute left-0 top-full pt-3 transition-[opacity,transform] duration-300 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] ${open ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0"}`}>
        <div className="glass w-[300px] p-1.5">
          {DOCS_MENU.map(([label, href, sub]) => (
            <Link key={href} href={href} className="block rounded-[12px] px-3.5 py-2.5 transition-colors hover:bg-surface-2/70">
              <span className="block text-[14px] font-medium">{label}</span>
              <span className="block text-[12.5px] text-muted">{sub}</span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<"paper" | "vault" | null>(null);
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "vault" ? "vault" : "paper");
  }, []);
  const toggle = () => {
    const next = theme === "vault" ? "paper" : "vault";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("twokey-theme", next);
    } catch {}
    setTheme(next);
  };
  const dark = theme === "vault";
  return (
    <button type="button" onClick={toggle} className="flex size-10 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2/70 hover:text-ink" aria-label={`Switch to the ${dark ? "light" : "dark"} theme`} title={dark ? "Light theme" : "Dark theme"}>
      {dark ? (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="10" cy="10" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <path key={a} d="M10 2.2v1.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" transform={`rotate(${a} 10 10)`} />
          ))}
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <path d="M16.2 12.4A6.6 6.6 0 0 1 7.6 3.8a6.6 6.6 0 1 0 8.6 8.6z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

/** A compact install action with the visitor's browser logo; hidden on phones (no extensions there). */
export function HeaderInstall(p: { builds: BrowserBuild[] }) {
  const b = useBrowser();
  const build = b && b !== "mobile" ? p.builds.find((x) => x.id === b && x.file) : undefined;
  if (!build) return null;
  return (
    <Link href={build.storeUrl ?? `/extension#${build.id}`} className="btn btn-secondary btn-sm hidden h-10 xl:inline-flex">
      <span className="btn-chip">
        <BrowserLogo b={build} size={16} />
      </span>
      Install
    </Link>
  );
}

export function ConnectButton() {
  const { account, wallet, openModal, disconnect } = useApp();
  const [menu, setMenu] = useState(false);
  if (!account) {
    return (
      <button type="button" onClick={openModal} className="btn btn-primary btn-sm h-10 px-4">
        Connect
      </button>
    );
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} className="btn btn-secondary btn-sm mono h-10 text-[12px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {wallet && <img src={wallet.icon} alt="" width={16} height={16} className="size-4 rounded" />}
        {account.address.slice(0, 4)}…{account.address.slice(-4)}
      </button>
      {menu && (
        <div className="glass absolute right-0 top-12 z-50 w-56 p-1.5">
          <Link href="/app" onClick={() => setMenu(false)} className="block rounded-[10px] px-3 py-2 text-[13.5px] hover:bg-surface-2/70">My vaults</Link>
          <button type="button" onClick={() => { navigator.clipboard.writeText(account.address); setMenu(false); }} className="block w-full rounded-[10px] px-3 py-2 text-left text-[13.5px] hover:bg-surface-2/70">Copy address</button>
          <button type="button" onClick={() => { disconnect(); setMenu(false); }} className="block w-full rounded-[10px] px-3 py-2 text-left text-[13.5px] text-danger hover:bg-surface-2/70">Disconnect {wallet?.name}</button>
        </div>
      )}
    </div>
  );
}

export function CaChip(p: { ca: string; className?: string }) {
  const { copied, copy } = useCopy();
  const cls = `mono inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3.5 text-[12px] tracking-[0.02em] text-muted transition-colors ${p.className ?? ""}`;
  if (!p.ca)
    return (
      <span className={cls} title="The contract address is not published yet">
        CA: <span className="text-ink">SOON</span>
      </span>
    );
  return (
    <button type="button" onClick={() => copy(p.ca)} className={`${cls} hover:border-line-strong hover:text-ink`} title={`Copy the contract address ${p.ca}`}>
      CA: <span className="text-ink">{copied ? "copied" : `${p.ca.slice(0, 4)}…${p.ca.slice(-4)}`}</span>
    </button>
  );
}

export function XLink(p: { url: string; className?: string }) {
  const icon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
  const cls = `flex size-10 items-center justify-center rounded-full text-muted transition-colors ${p.className ?? ""}`;
  if (!p.url)
    return (
      <span className={`${cls} opacity-60`} title="X account: soon" aria-label="X account: soon">
        {icon}
      </span>
    );
  return (
    <a href={p.url} target="_blank" rel="noreferrer" className={`${cls} hover:bg-surface-2/70 hover:text-ink`} aria-label="Lean Key on X" title="Lean Key on X">
      {icon}
    </a>
  );
}

export function MobileMenu(p: { builds: BrowserBuild[]; ca: string; xUrl: string }) {
  const [open, setOpen] = useState(false);
  const [top, setTop] = useState(69);
  const [mounted, setMounted] = useState(false);
  const path = usePathname();
  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    // the panel is portalled to <body>: the header's backdrop-filter would otherwise contain a fixed child
    if (open) setTop(document.querySelector("header")?.getBoundingClientRect().bottom ?? 69);
    document.documentElement.style.overflow = open ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);
  const links: [string, string][] = [...NAV.map(([l, h]) => [l, h] as [string, string]), ...DOCS_MENU.map(([l, h]) => [l, h] as [string, string])];
  return (
    <div className="lg:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? "Close the menu" : "Open the menu"} className="flex size-10 items-center justify-center rounded-full border border-line bg-surface text-ink">
        <span className="relative block h-3 w-4" aria-hidden="true">
          <span className={`absolute left-0 h-[1.5px] w-4 rounded-full bg-current transition-all duration-300 ${open ? "top-[5px] rotate-45" : "top-0"}`} />
          <span className={`absolute left-0 top-[5px] h-[1.5px] w-4 rounded-full bg-current transition-opacity duration-200 ${open ? "opacity-0" : ""}`} />
          <span className={`absolute left-0 h-[1.5px] w-4 rounded-full bg-current transition-all duration-300 ${open ? "top-[5px] -rotate-45" : "top-[10px]"}`} />
        </span>
      </button>
      {mounted && createPortal(
      <div id="mobile-nav" style={{ top }} className={`fixed inset-x-0 bottom-0 z-40 overflow-y-auto bg-bg px-5 pb-10 pt-4 transition-[opacity,transform] duration-300 lg:hidden ${open ? "visible translate-y-0 opacity-100" : "invisible -translate-y-2 opacity-0"}`}>
        <nav aria-label="Mobile" className="divide-y divide-line border-y border-line">
          {links.map(([l, h]) => (
            <Link key={h} href={h} className={`flex items-center justify-between py-3.5 text-[19px] ${isActive(path, h) ? "text-ink" : "text-muted"}`}>
              {l}
              <span aria-hidden="true" className="text-muted">→</span>
            </Link>
          ))}
        </nav>
        <div className="mt-7 grid gap-3">
          <InstallCta builds={p.builds} size="lg" className="w-full" />
        </div>
        <div className="mt-6 flex items-center justify-center gap-2">
          <CaChip ca={p.ca} />
          <XLink url={p.xUrl} />
        </div>
      </div>,
      document.body,
      )}
    </div>
  );
}
