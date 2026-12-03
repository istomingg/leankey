"use client";
/** Small shared pieces: copy buttons, serial-number addresses, buttons. */
import { useState, type ReactNode } from "react";
import Link from "next/link";

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  return {
    copied,
    copy: async (text: string, key = text) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(key);
        setTimeout(() => setCopied((c) => (c === key ? null : c)), 1400);
      } catch {}
    },
  };
}

export function CopyButton(p: { text: string; label?: string; className?: string }) {
  const { copied, copy } = useCopy();
  return (
    <button type="button" onClick={() => copy(p.text)} className={`mono rounded-full border border-line px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-line-strong hover:text-ink ${p.className ?? ""}`}>
      {copied ? "copied" : p.label ?? "copy"}
    </button>
  );
}

/** An address printed like a serial number: groups of four, monospace, copy on click. */
export function Serial(p: { value: string; tone?: "a" | "b" | "ink"; short?: boolean; className?: string }) {
  const { copied, copy } = useCopy();
  const groups = (p.value.match(/.{1,4}/g) ?? []).join(" ");
  const text = p.short ? `${p.value.slice(0, 4)} ${p.value.slice(4, 8)} … ${p.value.slice(-4)}` : groups;
  const tone = p.tone === "a" ? "text-key-a" : p.tone === "b" ? "text-key-b" : "text-ink";
  return (
    <button type="button" onClick={() => copy(p.value)} title={`Copy ${p.value}`} className={`mono break-all text-left ${tone} ${p.className ?? ""}`}>
      <span className="draw">{copied ? "copied to clipboard" : text}</span>
    </button>
  );
}

/** The arrow every forward action carries; it moves a little when the button is hovered. */
export function Arrow(p: { className?: string; down?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" className={`btn-arrow shrink-0 ${p.className ?? ""}`} style={p.down ? { rotate: "90deg" } : undefined}>
      <path d="M3 8h9.2M8.6 4.2 12.4 8l-3.8 3.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type Kind = "primary" | "accent" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md" | "lg";
const cls = (kind: Kind = "primary", size: Size = "md", extra = "") => `btn btn-${kind} btn-${size} ${extra}`;

interface BtnProps {
  children: ReactNode;
  kind?: Kind;
  size?: Size;
  className?: string;
  /** A leading icon (an <img> or an <svg>). */
  icon?: ReactNode;
  /** A trailing arrow that moves on hover. */
  arrow?: boolean;
}

/** The premium button: one system for every action on the site. */
export function Button(p: BtnProps & { onClick?: () => void; disabled?: boolean; type?: "button" | "submit" }) {
  return (
    <button type={p.type ?? "button"} onClick={p.onClick} disabled={p.disabled} className={cls(p.kind, p.size, p.className)}>
      {p.icon}
      {p.children}
      {p.arrow && <Arrow />}
    </button>
  );
}

export function LinkButton(p: BtnProps & { href: string; external?: boolean; download?: boolean }) {
  const c = cls(p.kind, p.size, p.className);
  const inner = (
    <>
      {p.icon}
      {p.children}
      {p.arrow && <Arrow />}
    </>
  );
  if (p.external || p.download) return <a href={p.href} className={c} target={p.external ? "_blank" : undefined} rel="noreferrer" download={p.download}>{inner}</a>;
  return <Link href={p.href} className={c}>{inner}</Link>;
}

export function ErrorNote(p: { error: string | null | undefined }) {
  if (!p.error) return null;
  return <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">{p.error}</p>;
}
