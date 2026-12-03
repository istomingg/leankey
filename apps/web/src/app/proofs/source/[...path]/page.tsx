import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { leanSource, proofs } from "@/lib/server/release";

export async function generateMetadata({ params }: { params: Promise<{ path: string[] }> }): Promise<Metadata> {
  const { path } = await params;
  return { title: path.join("/") };
}

/** The Lean sources the proofs were built from, served with line anchors (#L123). */
export default async function LeanSource({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const rel = path.join("/");
  const src = leanSource(rel);
  if (src === null) notFound();
  const lines = src.split("\n");
  const p = proofs();
  const here = p?.theorems.filter((t) => t.file === `program/${rel}`) ?? [];
  const marks = new Map(here.map((t) => [t.line, t]));
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-12 sm:px-8">
      <Link href="/proofs" className="draw text-[13px] text-muted hover:text-ink">← Proofs</Link>
      <h1 className="mono mt-4 break-all text-[20px]">{rel}</h1>
      <p className="mt-2 text-[13px] text-muted">
        {lines.length.toLocaleString("en-US")} lines · {here.length} theorems listed in proofs.json · source hash {p?.sourceHash.slice(0, 16)}…
      </p>
      <div className="mt-6 overflow-x-auto rounded-[14px] border border-line bg-surface">
        <table className="mono w-full border-collapse text-[12.5px] leading-[1.6]">
          <tbody>
            {lines.map((l, i) => {
              const n = i + 1;
              const t = marks.get(n);
              return (
                <tr key={n} id={`L${n}`} className={`target:bg-key-a/10 ${t ? "bg-key-b/5" : ""}`}>
                  <td className="w-12 select-none border-r border-line px-3 text-right align-top text-muted/70">
                    <a href={`#L${n}`} className="hover:text-ink">{n}</a>
                  </td>
                  <td className="whitespace-pre px-4 align-top">{l || " "}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
