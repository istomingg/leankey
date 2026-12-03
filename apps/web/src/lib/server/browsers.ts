import { BROWSERS, STORE_NAME, type BrowserBuild } from "@/lib/browsers";
import { extension } from "./release";
import { getSettings } from "./settings";
import { kb } from "@/lib/format";

/** Every browser with its real build (or none) and its store link (only if /admin has one). */
export function browserBuilds(): BrowserBuild[] {
  const ext = extension();
  const s = getSettings() as unknown as Record<string, string>;
  return BROWSERS.map((b) => {
    const f = ext?.files.find((x) => x.browser === b.build) ?? null;
    const storeUrl = b.store && s[b.store] ? s[b.store]! : null;
    return {
      id: b.id,
      name: b.name,
      logo: b.logo,
      status: storeUrl ? STORE_NAME[b.store!] : b.status,
      method: storeUrl ? "Install from the store" : b.method,
      file: f?.file ?? null,
      href: f ? `/downloads/${ext!.version}/${f.file}` : null,
      size: f ? kb(f.bytes) : null,
      sha256: f?.sha256 ?? null,
      storeUrl,
      storeName: storeUrl ? STORE_NAME[b.store!] : null,
    };
  });
}
