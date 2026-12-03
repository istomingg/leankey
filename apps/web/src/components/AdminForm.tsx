"use client";
import { useState } from "react";
import { Button, ErrorNote } from "./ui";

type S = Record<string, string | number>;

const FIELDS: { key: string; label: string; hint: string; type?: "number" | "textarea" }[] = [
  { key: "ca", label: "Contract address (CA)", hint: "Shown in the header exactly as entered. Empty shows CA: SOON." },
  { key: "xUrl", label: "X URL", hint: "https://x.com/…" },
  { key: "telegramUrl", label: "Telegram URL", hint: "https://t.me/…" },
  { key: "githubUrl", label: "Source code URL", hint: "Shown in the footer when set." },
  { key: "challengeVault", label: "Challenge vault", hint: "Overrides the vault from data/challenge.<network>.json. The secret key is shown only for the vault in that file." },
  { key: "bannerText", label: "Banner text", hint: "One line under the header. Empty hides it.", type: "textarea" },
  { key: "mainnetLimitSol", label: "Recommended mainnet limit, SOL per vault", hint: "Shown in the mainnet banner and as a warning in the app.", type: "number" },
  { key: "storeChrome", label: "Chrome Web Store URL", hint: "Store buttons appear on /extension only when set." },
  { key: "storeEdge", label: "Edge Add-ons URL", hint: "" },
  { key: "storeFirefox", label: "Firefox Add-ons URL", hint: "" },
  { key: "securityContact", label: "Security contact", hint: "An email or https URL, shown on /security and /challenge." },
];

export function AdminForm(p: { initial: S }) {
  const [s, setS] = useState<S>(p.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const r = await fetch("/api/admin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(s) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      setS(j.settings);
      setSaved(new Date().toLocaleTimeString("en-GB"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="max-w-[760px]"
    >
      <div className="divide-y divide-line border-y border-line">
        {FIELDS.map((f) => (
          <label key={f.key} className="grid gap-1.5 py-4 md:grid-cols-[240px_minmax(0,1fr)] md:gap-6">
            <span>
              <span className="block text-[14px] font-medium">{f.label}</span>
              {f.hint && <span className="mt-0.5 block text-[12px] text-muted">{f.hint}</span>}
            </span>
            {f.type === "textarea" ? (
              <textarea value={String(s[f.key] ?? "")} onChange={(e) => setS({ ...s, [f.key]: e.target.value })} rows={2} className="rounded-[10px] border border-line-strong bg-bg px-3 py-2 text-[14px] outline-none focus:border-key-a" />
            ) : (
              <input
                value={String(s[f.key] ?? "")}
                onChange={(e) => setS({ ...s, [f.key]: f.type === "number" ? e.target.value : e.target.value })}
                inputMode={f.type === "number" ? "decimal" : undefined}
                spellCheck={false}
                className="mono h-11 rounded-[10px] border border-line-strong bg-bg px-3 text-[13px] outline-none focus:border-key-a"
              />
            )}
          </label>
        ))}
      </div>
      <div className="mt-5"><ErrorNote error={error} /></div>
      <div className="mt-5 flex items-center gap-4">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        {saved && <span className="text-[13px] text-key-b">Saved at {saved}. Pages show it on the next load.</span>}
      </div>
    </form>
  );
}
