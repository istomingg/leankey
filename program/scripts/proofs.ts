#!/usr/bin/env bun
/**
 * `make proofs`: build/proofs.json — every theorem in Twokey/Proofs with its statement as written,
 * its file:line, the axioms Lean's kernel reports for it, and what it was built from. Fails if any
 * theorem rests on more than propext, Quot.sound and Classical.choice, or if `sorry` appears.
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const ROOT = join(import.meta.dir, "..");
const STANDARD = new Set(["propext", "Quot.sound", "Classical.choice"]);
const KIND: Record<string, string> = {
  "Wots.lean": "WOTS+ specification",
  "Machine.lean": "State machine",
  "Code.lean": "Program source",
};

interface Theorem {
  name: string;
  short: string;
  title: string | null;
  doc: string;
  statement: string;
  file: string;
  line: number;
  kind: string;
  axioms: string[];
}

const sh = (cmd: string, args: string[], cwd = ROOT) => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "") + (r.stderr ?? "") };
};

const proofsDir = join(ROOT, "Twokey/Proofs");
const theorems: Theorem[] = [];
const ORDER = ["Wots.lean", "Machine.lean", "Code.lean"];
for (const f of readdirSync(proofsDir).filter((f) => f.endsWith(".lean")).sort((a, b) => (ORDER.indexOf(a) + 99) % 100 - (ORDER.indexOf(b) + 99) % 100)) {
  const path = join(proofsDir, f);
  const lines = readFileSync(path, "utf8").split("\n");
  let ns = "";
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const nsm = l.match(/^namespace (\S+)/);
    if (nsm) ns = nsm[1]!;
    const m = l.match(/^theorem (\S+)/);
    if (!m) continue;
    // docstring directly above
    let doc = "";
    if (lines[i - 1]?.trimEnd().endsWith("-/")) {
      let j = i - 1;
      while (j >= 0 && !lines[j]!.includes("/--")) j--;
      doc = lines.slice(j, i).join("\n").replace(/^\/--\s*/, "").replace(/\s*-\/\s*$/, "").replace(/\s+/g, " ").trim();
    }
    // the statement: up to `:= by` / `:=` or the first equation line `  | `
    const stmt: string[] = [];
    for (let j = i; j < lines.length; j++) {
      const s = lines[j]!;
      if (j > i && /^\s+\|/.test(s)) break;
      const at = s.indexOf(":=");
      if (at >= 0) { stmt.push(s.slice(0, at)); break; }
      stmt.push(s);
    }
    const title = doc.match(/^\*\*(.+?)\*\*/)?.[1]?.replace(/\.$/, "") ?? null;
    theorems.push({
      name: `${ns}.${m[1]}`,
      short: m[1]!,
      title,
      doc: doc.replace(/^\*\*.+?\*\*\s*/, ""),
      statement: stmt.join("\n").trim(),
      file: relative(join(ROOT, ".."), path),
      line: i + 1,
      kind: KIND[f] ?? f,
      axioms: [],
    });
  }
}

// no sorry anywhere in the Lean sources
const sorry = sh("grep", ["-rnw", "sorry", "Twokey", "Vectors.lean"]);
if (sorry.out.trim()) {
  console.error("`sorry` found:\n" + sorry.out);
  process.exit(1);
}

mkdirSync(join(ROOT, "build"), { recursive: true });
const axFile = join(ROOT, "build/Axioms.lean");
writeFileSync(axFile, "import Twokey\n" + theorems.map((t) => `#print axioms ${t.name}`).join("\n") + "\n");
const ax = sh("lake", ["env", "lean", axFile]);
if (!ax.ok || /error/.test(ax.out)) {
  console.error(ax.out);
  process.exit(1);
}
const found = new Map<string, string[]>();
for (const m of ax.out.matchAll(/'(.+?)' (does not depend on any axioms|depends on axioms: \[([^\]]*)\])/gs)) {
  found.set(m[1]!, (m[3] ?? "").split(",").map((a) => a.trim()).filter(Boolean));
}
const beyond: string[] = [];
for (const t of theorems) {
  const a = found.get(t.name);
  if (!a) { console.error(`no axiom report for ${t.name}`); process.exit(1); }
  t.axioms = a;
  const extra = a.filter((x) => !STANDARD.has(x));
  if (extra.length) beyond.push(`${t.name}: ${extra.join(", ")}`);
}
if (beyond.length) {
  console.error("theorems resting on more than propext, Quot.sound, Classical.choice:\n  " + beyond.join("\n  "));
  process.exit(1);
}

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const leanFiles: string[] = [];
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith(".lean")) leanFiles.push(p);
  }
};
walk(join(ROOT, "Twokey"));
leanFiles.sort();
const sourceHash = sha(leanFiles.map((p) => relative(ROOT, p) + "\0" + readFileSync(p, "utf8")).join("\0"));
const so = join(ROOT, "build/twokey.so");
const program = existsSync(so) ? { file: "program/build/twokey.so", sha256: sha(readFileSync(so)), bytes: readFileSync(so).length } : null;
const git = sh("git", ["rev-parse", "HEAD"]);
const lakefile = readFileSync(join(ROOT, "lakefile.toml"), "utf8");
const out = {
  generated: new Date().toISOString(),
  commit: git.ok ? git.out.trim() : null,
  sourceHash,
  lean: readFileSync(join(ROOT, "lean-toolchain"), "utf8").trim(),
  leanSvm: { repo: "https://github.com/aeyakovenko/lean-svm", rev: lakefile.match(/rev = "([0-9a-f]+)"/)?.[1] ?? null },
  program,
  standardAxioms: [...STANDARD],
  theorems,
};
writeFileSync(join(ROOT, "build/proofs.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`${theorems.length} theorems, ${theorems.filter((t) => t.title).length} headline; none rest on more than propext, Quot.sound, Classical.choice; no sorry`);
