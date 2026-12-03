/** Small building blocks of the extension UI, in the site's design language. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { browser } from "wxt/browser";
import QRCode from "qrcode";

export async function bg<T = unknown>(type: string, payload: Record<string, unknown> = {}): Promise<T> {
  const r = (await browser.runtime.sendMessage({ bg: type, ...payload })) as { ok: boolean; result?: T; error?: string } | undefined;
  if (!r) throw new Error("The background did not answer.");
  if (!r.ok) throw new Error(r.error ?? "Failed");
  return r.result as T;
}

export function Button(p: { children: ReactNode; onClick?: () => void; kind?: "primary" | "secondary" | "danger" | "ghost"; disabled?: boolean; type?: "button" | "submit"; full?: boolean; small?: boolean }) {
  const k = p.kind ?? "primary";
  const cls = {
    primary: "border-transparent bg-[linear-gradient(135deg,#0000ff,#2626ff)] text-white shadow-[0_10px_22px_-12px_rgba(0,0,255,0.5)] hover:brightness-110",
    secondary: "bg-surface text-ink border-line hover:border-key-a hover:text-key-a",
    danger: "bg-transparent text-danger border-danger/50 hover:border-danger",
    ghost: "bg-transparent text-muted border-transparent hover:text-key-a",
  }[k];
  return (
    <button
      type={p.type ?? "button"}
      disabled={p.disabled}
      onClick={p.onClick}
      className={`${p.full ? "w-full" : ""} ${p.small ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-sm"} inline-flex items-center justify-center gap-2 rounded-[10px] border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${cls}`}
    >
      {p.children}
    </button>
  );
}

export function Card(p: { children: ReactNode; className?: string; tone?: "a" | "b" | "danger" }) {
  const edge = p.tone === "a" ? "border-key-a/40" : p.tone === "b" ? "border-key-b/40" : p.tone === "danger" ? "border-danger/50" : "border-line";
  return <div className={`rounded-[12px] border bg-surface ${edge} ${p.className ?? ""}`}>{p.children}</div>;
}

export function Label(p: { children: ReactNode }) {
  return <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-muted">{p.children}</div>;
}

export function Input(p: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; mono?: boolean; autoFocus?: boolean; id?: string; ariaLabel?: string }) {
  return (
    <input
      id={p.id}
      aria-label={p.ariaLabel}
      autoFocus={p.autoFocus}
      type={p.type ?? "text"}
      value={p.value}
      placeholder={p.placeholder}
      onChange={(e) => p.onChange(e.target.value)}
      spellCheck={false}
      autoComplete="off"
      className={`h-10 w-full rounded-[10px] border border-line bg-bg px-3 text-sm text-ink outline-none placeholder:text-muted/70 focus:border-key-a ${p.mono ? "mono" : ""}`}
    />
  );
}

export function ErrorText(p: { error: string | null }) {
  if (!p.error) return null;
  return <div role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-[13px] text-danger">{p.error}</div>;
}

/** An address as a serial number: groups of four, monospace, copy on click. */
export function Address(p: { value: string; tone?: "a" | "b"; full?: boolean; className?: string }) {
  const [copied, setCopied] = useState(false);
  const groups = useMemo(() => (p.value.match(/.{1,4}/g) ?? []).join(" "), [p.value]);
  const shown = p.full ? groups : `${p.value.slice(0, 4)} ${p.value.slice(4, 8)} … ${p.value.slice(-4)}`;
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard.writeText(p.value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className={`mono break-all text-left text-[12px] leading-relaxed ${p.tone === "a" ? "text-key-a" : p.tone === "b" ? "text-key-b" : "text-ink"} decoration-line underline-offset-4 hover:underline ${p.className ?? ""}`}
    >
      {copied ? "copied" : shown}
    </button>
  );
}

export function NetworkBadge(p: { network: string }) {
  if (p.network === "mainnet") return <span className="mono rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted">mainnet</span>;
  return <span className="mono rounded-full border border-key-b/50 px-2 py-0.5 text-[10px] uppercase tracking-wider text-key-b">{p.network}</span>;
}

export function QR(p: { value: string; size?: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    QRCode.toDataURL(p.value, { margin: 1, width: (p.size ?? 160) * 2, color: { dark: css.getPropertyValue("--ink").trim() || "#0b1533", light: "#00000000" } }).then(setSrc);
  }, [p.value, p.size]);
  return src ? <img src={src} width={p.size ?? 160} height={p.size ?? 160} alt="QR code of the address" /> : <div style={{ width: p.size ?? 160, height: p.size ?? 160 }} />;
}

/** A small guilloché rosette: two interlaced hypotrochoid rings, Key A outside, Key B inside. */
export function Rosette(p: { size?: number; className?: string }) {
  const s = p.size ?? 64;
  const path = (R: number, r: number, d: number, turns: number, n = 900) => {
    let out = "";
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2 * turns;
      const x = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t);
      const y = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t);
      out += `${i ? "L" : "M"}${(50 + x).toFixed(2)} ${(50 + y).toFixed(2)}`;
    }
    return out;
  };
  const a = useMemo(() => path(46, 46 / 16 * 3, 14, 3), []);
  const b = useMemo(() => path(30, 30 / 13 * 2, 9, 2), []);
  return (
    <svg viewBox="0 0 100 100" width={s} height={s} className={p.className} aria-hidden="true">
      <path d={a} fill="none" stroke="var(--key-a)" strokeWidth="0.45" />
      <path d={b} fill="none" stroke="var(--key-b)" strokeWidth="0.45" />
    </svg>
  );
}

/** A row of dots, the Lean Key motif, under a header. */
export function Microtext(_p: { text?: string }) {
  return <div className="dot-rule" aria-hidden="true" />;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then(
      (d) => live && (setData(d), setError(null), setLoading(false)),
      (e) => live && (setError(e instanceof Error ? e.message : String(e)), setLoading(false)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

export function applyTheme() {
  const t = localStorage.getItem("twokey-theme");
  if (t === "paper" || t === "vault") document.documentElement.dataset.theme = t;
}
