/**
 * The documentation: MDX files in the repository's docs/ folder, with a small frontmatter block
 * (title, description, section, order). Rendered on the server with @mdx-js/mdx.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import * as runtime from "react/jsx-runtime";
import { evaluate } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import type { ComponentType } from "react";

const CANDIDATES = [process.env.LEANKEY_DOCS_DIR, join(process.cwd(), "docs"), join(process.cwd(), "../../docs")].filter(Boolean) as string[];
export const DOCS_DIR = CANDIDATES.find((d) => existsSync(join(d, "overview.mdx"))) ?? CANDIDATES[CANDIDATES.length - 1]!;
export const SECTIONS = ["Start", "Concepts", "Guides", "Reference", "Safety"];

export interface DocMeta {
  slug: string;
  title: string;
  description: string;
  section: string;
  order: number;
}
export interface Heading {
  depth: 2 | 3;
  text: string;
  id: string;
}

function parse(src: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  if (!m) return { meta: {}, body: src };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
  return { meta, body: src.slice(m[0].length) };
}

let cache: { at: number; list: DocMeta[] } | null = null;
export function listDocs(): DocMeta[] {
  const mtime = existsSync(DOCS_DIR) ? statSync(DOCS_DIR).mtimeMs : 0;
  if (cache && cache.at === mtime && process.env.NODE_ENV === "production") return cache.list;
  if (!existsSync(DOCS_DIR)) return [];
  const list = readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith(".mdx"))
    .map((f) => {
      const { meta } = parse(readFileSync(join(DOCS_DIR, f), "utf8"));
      return { slug: f.replace(/\.mdx$/, ""), title: meta.title ?? f, description: meta.description ?? "", section: meta.section ?? "Reference", order: Number(meta.order ?? 99) };
    })
    .sort((a, b) => SECTIONS.indexOf(a.section) - SECTIONS.indexOf(b.section) || a.order - b.order);
  cache = { at: mtime, list };
  return list;
}

export function slugify(text: string, seen: Map<string, number>) {
  const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-") || "section";
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

type HNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] };
const textOf = (n: HNode): string => (n.type === "text" ? n.value ?? "" : (n.children ?? []).map(textOf).join(""));

/** Gives h2/h3 their ids and collects them for the table of contents. */
function rehypeHeadings(out: Heading[]) {
  return () => (tree: HNode) => {
    const seen = new Map<string, number>();
    const walk = (n: HNode) => {
      if (n.type === "element" && (n.tagName === "h2" || n.tagName === "h3")) {
        const text = textOf(n);
        const id = slugify(text, seen);
        n.properties = { ...(n.properties ?? {}), id };
        out.push({ depth: n.tagName === "h2" ? 2 : 3, text, id });
      }
      n.children?.forEach(walk);
    };
    walk(tree);
  };
}

export async function loadDoc(slug: string): Promise<{ meta: DocMeta; Content: ComponentType<{ components?: Record<string, unknown> }>; headings: Heading[]; words: number } | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const file = join(DOCS_DIR, `${slug}.mdx`);
  if (!existsSync(file)) return null;
  const { body } = parse(readFileSync(file, "utf8"));
  const meta = listDocs().find((d) => d.slug === slug)!;
  const headings: Heading[] = [];
  const mod = await evaluate(body, { ...(runtime as unknown as Parameters<typeof evaluate>[1]), remarkPlugins: [remarkGfm], rehypePlugins: [rehypeHeadings(headings)] });
  return { meta, Content: mod.default as ComponentType<{ components?: Record<string, unknown> }>, headings, words: body.split(/\s+/).length };
}

/** Every page's headings, for the search box. */
export function searchIndex(): { slug: string; title: string; section: string; headings: { text: string; id: string }[] }[] {
  return listDocs().map((d) => {
    const { body } = parse(readFileSync(join(DOCS_DIR, `${d.slug}.mdx`), "utf8"));
    const seen = new Map<string, number>();
    const headings: { text: string; id: string }[] = [];
    let fence = false;
    for (const line of body.split("\n")) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (fence) continue;
      const m = /^(##|###)\s+(.+?)\s*$/.exec(line);
      if (m) {
        const text = m[2]!.replace(/`([^`]*)`/g, "$1").replace(/\*\*([^*]*)\*\*/g, "$1").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
        headings.push({ text, id: slugify(text, seen) });
      }
    }
    return { slug: d.slug, title: d.title, section: d.section, headings };
  });
}
