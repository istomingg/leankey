import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { DocsSearch } from "@/components/DocsSearch";
import { SECTIONS, listDocs, loadDoc, searchIndex } from "@/lib/server/docs";

type Params = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const d = listDocs().find((x) => x.slug === (slug?.[0] ?? "overview"));
  return d ? { title: `${d.title} · Docs`, description: d.description } : { title: "Docs" };
}

const components = {
  a: (p: { href?: string; children?: ReactNode }) =>
    p.href?.startsWith("/") ? <Link href={p.href}>{p.children}</Link> : <a href={p.href} target="_blank" rel="noreferrer">{p.children}</a>,
  table: (p: { children?: ReactNode }) => (
    <div className="table-wrap">
      <table>{p.children}</table>
    </div>
  ),
};

export default async function DocsPage({ params }: Params) {
  const { slug } = await params;
  if (slug && slug.length > 1) notFound();
  const doc = await loadDoc(slug?.[0] ?? "overview");
  if (!doc) notFound();
  const all = listDocs();
  const i = all.findIndex((d) => d.slug === doc.meta.slug);
  const prev = all[i - 1];
  const next = all[i + 1];
  const { Content } = doc;
  return (
    <div className="mx-auto grid max-w-[1280px] gap-10 px-5 pt-12 sm:px-8 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_200px]">
      <aside className="lg:sticky lg:top-[120px] lg:max-h-[calc(100vh-140px)] lg:self-start lg:overflow-auto">
        <DocsSearch index={searchIndex()} />
        <nav aria-label="Documentation" className="mt-6 hidden lg:block">
          {SECTIONS.map((s) => {
            const pages = all.filter((d) => d.section === s);
            if (!pages.length) return null;
            return (
              <div key={s} className="mb-6">
                <div className="eyebrow mb-2">{s}</div>
                <ul className="space-y-0.5">
                  {pages.map((d) => (
                    <li key={d.slug}>
                      <Link
                        href={`/docs/${d.slug}`}
                        aria-current={d.slug === doc.meta.slug ? "page" : undefined}
                        className={`block border-l py-1 pl-3 text-[14px] ${d.slug === doc.meta.slug ? "border-key-a text-ink" : "border-line text-muted hover:border-line-strong hover:text-ink"}`}
                      >
                        {d.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
        <details className="mt-4 lg:hidden">
          <summary className="cursor-pointer text-[14px] text-muted">All pages</summary>
          <ul className="mt-3 space-y-1">
            {all.map((d) => (
              <li key={d.slug}><Link href={`/docs/${d.slug}`} className="text-[14px]">{d.section} · {d.title}</Link></li>
            ))}
          </ul>
        </details>
      </aside>

      <article className="min-w-0 pb-10">
        <div className="eyebrow">{doc.meta.section}</div>
        <h1 className="display mt-3 text-[clamp(38px,5vw,56px)]">{doc.meta.title}</h1>
        {doc.meta.description && <p className="mt-3 max-w-[720px] text-[17px] text-muted">{doc.meta.description}</p>}
        <div className="prose-twokey mt-10 max-w-[760px]">
          <Content components={components} />
        </div>
        <nav className="mt-16 grid max-w-[760px] gap-3 border-t border-line pt-6 sm:grid-cols-2" aria-label="Pages">
          {prev ? (
            <Link href={`/docs/${prev.slug}`} className="rounded-[10px] border border-line px-4 py-3 hover:border-line-strong">
              <span className="block text-[11px] text-muted">Previous</span>
              <span className="text-[15px]">{prev.title}</span>
            </Link>
          ) : <span />}
          {next && (
            <Link href={`/docs/${next.slug}`} className="rounded-[10px] border border-line px-4 py-3 text-right hover:border-line-strong">
              <span className="block text-[11px] text-muted">Next</span>
              <span className="text-[15px]">{next.title}</span>
            </Link>
          )}
        </nav>
      </article>

      <aside className="hidden xl:block">
        <div className="sticky top-[120px]">
          <div className="eyebrow mb-3">On this page</div>
          <ul className="space-y-1.5 border-l border-line">
            {doc.headings.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`} className={`block text-[12.5px] leading-snug text-muted hover:text-ink ${h.depth === 3 ? "pl-6" : "pl-3"}`}>{h.text}</a>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
