/** `curl -fsSL <site>/install.sh | sh`: picks the binary for this system and checks its sha256. */
import { cli } from "@/lib/server/release";
import { SITE_URL } from "@/lib/server/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const c = cli();
  if (!c) return new Response("echo 'No CLI release yet.' >&2; exit 1\n", { headers: { "content-type": "text/x-shellscript" } });
  const pick = (t: string) => c.files.find((f) => f.target === t);
  const arm = pick("bun-darwin-arm64");
  const mac = pick("bun-darwin-x64");
  const lin = pick("bun-linux-x64");
  const script = `#!/bin/sh
# Lean Key CLI ${c.version} installer. Downloads one binary from ${SITE_URL}, checks its sha256, installs it.
set -eu
os=$(uname -s); arch=$(uname -m)
case "$os-$arch" in
  Darwin-arm64) file="${arm?.file ?? ""}"; sum="${arm?.sha256 ?? ""}" ;;
  Darwin-x86_64) file="${mac?.file ?? ""}"; sum="${mac?.sha256 ?? ""}" ;;
  Linux-x86_64) file="${lin?.file ?? ""}"; sum="${lin?.sha256 ?? ""}" ;;
  *) echo "No Lean Key binary for $os $arch. Run it from source with Bun: bun apps/cli/src/main.ts" >&2; exit 1 ;;
esac
[ -n "$file" ] || { echo "No binary for this system in this release." >&2; exit 1; }
dir="\${LEANKEY_INSTALL_DIR:-$HOME/.local/bin}"
mkdir -p "$dir"
tmp=$(mktemp)
echo "downloading $file"
curl -fsSL "${SITE_URL}/$file" -o "$tmp"
if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$tmp" | cut -d' ' -f1); else got=$(shasum -a 256 "$tmp" | cut -d' ' -f1); fi
if [ "$got" != "$sum" ]; then echo "sha256 mismatch: expected $sum, got $got. Not installed." >&2; rm -f "$tmp"; exit 1; fi
chmod 755 "$tmp"; mv "$tmp" "$dir/leankey"
echo "installed $dir/leankey (sha256 $sum)"
case ":$PATH:" in *":$dir:"*) ;; *) echo "add $dir to your PATH" ;; esac
"$dir/leankey" --help | head -1
`;
  return new Response(script, { headers: { "content-type": "text/x-shellscript; charset=utf-8", "cache-control": "no-store" } });
}
