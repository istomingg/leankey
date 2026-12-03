#!/usr/bin/env bun
/**
 * Builds every browser target and puts the archives where the site serves them:
 * apps/web/public/downloads/<version>/
 *
 *   leankey-<v>-chrome.zip     Chrome, Brave, Arc, Opera (load unpacked or the Web Store later)
 *   leankey-<v>-edge.zip       Microsoft Edge
 *   leankey-<v>-firefox.zip    Firefox 140+ (MV3)
 *   leankey-<v>-sources.zip    the sources AMO asks for
 *   leankey-<v>-safari-xcode.zip  the Xcode project from safari-web-extension-converter (macOS)
 *
 * and writes extension.json there with each file's sha256 and size, which scripts/release.ts signs.
 * Nothing is uploaded to any store. Firefox signing (web-ext sign --channel=unlisted) runs only
 * with --sign-firefox and AMO_JWT_ISSUER / AMO_JWT_SECRET set, because it submits to AMO.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json";

const EXT = join(import.meta.dir, "..");
const ROOT = join(EXT, "../..");
const version = pkg.version;
const OUT = join(ROOT, "apps/web/public/downloads", version);
const wxt = join(EXT, "node_modules/.bin/wxt");

function run(cmd: string, args: string[], cwd = EXT) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
const sha256 = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
rmSync(join(EXT, ".output"), { recursive: true, force: true });

const files: { browser: string; file: string; sha256: string; bytes: number; note: string }[] = [];
function add(browser: string, src: string, note: string) {
  const name = `leankey-${version}-${browser}.zip`;
  cpSync(src, join(OUT, name));
  files.push({ browser, file: name, sha256: sha256(join(OUT, name)), bytes: statSync(join(OUT, name)).size, note });
  console.log(`  ${name}  ${statSync(join(OUT, name)).size.toLocaleString("en-US")} B`);
}
const zipOf = (suffix: string) => {
  const f = readdirSync(join(EXT, ".output")).find((x) => x.endsWith(`-${suffix}.zip`));
  if (!f) throw new Error(`no zip for ${suffix}`);
  return join(EXT, ".output", f);
};

/**
 * The source archive store reviewers rebuild from: the extension and the workspace package it
 * imports (@twokey/core), from an explicit list, so nothing else in the repository can slip in.
 */
function sourcesZip(): string {
  const ROOT = join(EXT, "../..");
  const stage = mkdtempSync(join(tmpdir(), "leankey-sources-"));
  const skip = /(^|\/)(node_modules|\.output|\.wxt|screens|screenshots|chrome-profile)(\/|$)|e2e-report\.json$|\.env/;
  const copy = (rel: string) => cpSync(join(ROOT, rel), join(stage, rel), { recursive: true, filter: (src) => !skip.test(src.slice(ROOT.length + 1)) });
  for (const rel of ["packages/core/package.json", "packages/core/tsconfig.json", "packages/core/src", "packages/core/test", "apps/extension", "bun.lock"]) copy(rel);
  writeFileSync(join(stage, "package.json"), JSON.stringify({ name: "leankey", private: true, workspaces: ["packages/core", "apps/extension"] }, null, 2) + "\n");
  writeFileSync(join(stage, "BUILD.md"), [
    "# Building the Lean Key extension from source",
    "",
    "Requirements: Bun 1.3 or later (https://bun.sh), macOS or Linux.",
    "",
    "```sh",
    "bun install",
    "cd apps/extension",
    "bunx wxt zip -b firefox --mv3   # Firefox; -b chrome / -b edge for the others",
    "```",
    "",
    "The output is in apps/extension/.output/. packages/core is the shared TypeScript library",
    "(intent encoding, WOTS+, the vault client) that the extension imports as @twokey/core.",
    "",
  ].join("\n"));
  const out = join(EXT, ".output", `leankey-${version}-sources-full.zip`);
  rmSync(out, { force: true });
  run("zip", ["-q", "-X", "-r", out, "."], stage);
  rmSync(stage, { recursive: true, force: true });
  return out;
}

console.log("chrome…");
run(wxt, ["zip", "-b", "chrome"]);
add("chrome", zipOf("chrome"), "Chrome, Brave, Arc, Opera");
console.log("edge…");
run(wxt, ["zip", "-b", "edge"]);
add("edge", zipOf("edge"), "Microsoft Edge");
console.log("firefox…");
run(wxt, ["zip", "-b", "firefox", "--mv3"]);
add("firefox", zipOf("firefox"), "Firefox 140+, MV3");
add("sources", sourcesZip(), "Source archive for store review (extension + @twokey/core)");

if (process.argv.includes("--sign-firefox")) {
  if (!process.env.AMO_JWT_ISSUER || !process.env.AMO_JWT_SECRET) throw new Error("--sign-firefox needs AMO_JWT_ISSUER and AMO_JWT_SECRET");
  run("bunx", ["web-ext@8", "sign", "--channel=unlisted", "--source-dir", join(EXT, ".output/firefox-mv3"), "--artifacts-dir", OUT,
    "--api-key", process.env.AMO_JWT_ISSUER, "--api-secret", process.env.AMO_JWT_SECRET]);
}

let safari = "not built: Xcode's safari-web-extension-converter was not found";
if (spawnSync("xcrun", ["--find", "safari-web-extension-converter"]).status === 0) {
  console.log("safari…");
  run(wxt, ["build", "-b", "safari", "--mv3"]);
  const proj = join(EXT, ".output/safari-xcode");
  rmSync(proj, { recursive: true, force: true });
  run("xcrun", [
    "safari-web-extension-converter", join(EXT, ".output/safari-mv3"),
    "--project-location", proj, "--app-name", "Lean Key", "--bundle-identifier", "dev.leankey.wallet",
    "--swift", "--macos-only", "--copy-resources", "--no-open", "--no-prompt", "--force",
  ]);
  // the converter derives the app's bundle id from the app name, but the extension's is
  // dev.leankey.wallet.Extension; the extension's id has to start with the app's
  const pbx = join(proj, "Lean Key/Lean Key.xcodeproj/project.pbxproj");
  writeFileSync(pbx, readFileSync(pbx, "utf8").replace(/PRODUCT_BUNDLE_IDENTIFIER = "?dev\.leankey\.(?!wallet)[^;]*;/g, "PRODUCT_BUNDLE_IDENTIFIER = dev.leankey.wallet;"));
  // check that the project compiles (unsigned); the archive ships the project, not a binary
  const build = spawnSync("xcodebuild", ["-project", join(proj, "Lean Key/Lean Key.xcodeproj"), "-scheme", "Lean Key", "-configuration", "Release",
    "-derivedDataPath", join(EXT, ".output/safari-derived"), "CODE_SIGNING_ALLOWED=NO", "build"], { encoding: "utf8" });
  safari = build.status === 0 ? "Xcode project compiles unsigned (xcodebuild, CODE_SIGNING_ALLOWED=NO)" : `Xcode project generated; xcodebuild failed: ${(build.stdout + build.stderr).split("\n").filter((l) => l.includes("error")).slice(0, 3).join(" / ")}`;
  console.log(`  ${safari}`);
  const zip = join(EXT, ".output/safari-xcode.zip");
  run("ditto", ["-c", "-k", "--keepParent", join(proj, "Lean Key"), zip]);
  add("safari-xcode", zip, "Xcode project for Safari on macOS: open, sign with your team, run");
}

const manifest = {
  version,
  builtAt: new Date().toISOString(),
  wxt: JSON.parse(readFileSync(join(EXT, "node_modules/wxt/package.json"), "utf8")).version,
  safari,
  files,
};
writeFileSync(join(OUT, "extension.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`\n${files.length} archives in apps/web/public/downloads/${version}/`);
if (!existsSync(join(OUT, "extension.json"))) process.exit(1);
