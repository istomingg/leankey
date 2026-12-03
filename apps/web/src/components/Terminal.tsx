"use client";
import { useCopy } from "./ui";

/** A terminal pane, light like Lean's editor panes, with a "Copy commands" button that copies only the $ lines. */
export function Terminal(p: { lines: string[]; title?: string; className?: string }) {
  const { copied, copy } = useCopy();
  const commands = p.lines.filter((l) => l.startsWith("$ ")).map((l) => l.slice(2)).join("\n");
  return (
    <div className={`overflow-hidden rounded-[12px] border border-line bg-terminal text-terminal-ink shadow-[var(--shadow-1)] ${p.className ?? ""}`}>
      <div className="flex items-center justify-between border-b border-line bg-code-head px-4 py-2">
        <span className="mono text-[11.5px] text-muted">{p.title ?? "terminal"}</span>
        {commands && (
          <button type="button" onClick={() => copy(commands)} className="rounded-[7px] border border-line bg-surface px-2.5 py-1 text-[12px] font-medium text-ink/80 transition-colors hover:border-key-a-line hover:text-key-a">
            {copied ? "copied" : "Copy commands"}
          </button>
        )}
      </div>
      <pre className="mono whitespace-pre-wrap px-4 py-4 text-[12.5px] leading-[1.75] [overflow-wrap:anywhere]">
        {p.lines.map((l, i) => (
          <div key={i} className={l.startsWith("#") ? "text-syn-com" : l.startsWith("$ ") ? "text-ink" : "text-syn-type"}>
            {l.startsWith("$ ") ? (
              <>
                <span className="select-none text-key-a">$ </span>
                {l.slice(2)}
              </>
            ) : (
              l || " "
            )}
          </div>
        ))}
      </pre>
    </div>
  );
}
