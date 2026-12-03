"use client";
/** The questions that matter before a deposit; the rest live in the docs. */
import { useState, type ReactNode } from "react";
import { PlusMinus } from "../browsers";

export function Faq(p: { items: { q: string; a: ReactNode }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <ul className="border-t border-line">
      {p.items.map(({ q, a }, i) => {
        const on = open === i;
        return (
          <li key={q} className={`border-b border-line ${on ? "acc-open" : ""}`}>
            <button type="button" onClick={() => setOpen(on ? null : i)} aria-expanded={on} className="flex w-full items-center justify-between gap-6 py-5 text-left">
              <span className="text-[17px] font-medium tracking-[-0.01em] sm:text-[18px]">{q}</span>
              <PlusMinus open={on} />
            </button>
            <div className="acc-body">
              <div>
                <div className="max-w-[760px] pb-6 text-[15px] leading-relaxed text-muted">{a}</div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
