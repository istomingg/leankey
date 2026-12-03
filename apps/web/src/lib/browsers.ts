/**
 * The browsers Lean Key has a build for, and how each one installs it today. Nothing here says
 * "store" unless /admin holds a store link: until then every build is a developer build.
 */
export type BrowserId = "chrome" | "brave" | "edge" | "firefox" | "opera" | "arc" | "safari";
export type BuildId = "chrome" | "edge" | "firefox" | "safari-xcode";
export type StoreKey = "storeChrome" | "storeEdge" | "storeFirefox";

export interface BrowserMeta {
  id: BrowserId;
  name: string;
  logo: string;
  build: BuildId;
  /** How it installs without a store listing. */
  status: string;
  method: string;
  store?: StoreKey;
}

export const BROWSERS: BrowserMeta[] = [
  { id: "chrome", name: "Chrome", logo: "/browsers/chrome.svg", build: "chrome", status: "Developer build", method: "Load unpacked", store: "storeChrome" },
  { id: "brave", name: "Brave", logo: "/browsers/brave.svg", build: "chrome", status: "Developer build", method: "Load unpacked", store: "storeChrome" },
  { id: "edge", name: "Edge", logo: "/browsers/edge.svg", build: "edge", status: "Developer build", method: "Load unpacked", store: "storeEdge" },
  { id: "firefox", name: "Firefox", logo: "/browsers/firefox.svg", build: "firefox", status: "Temporary add-on", method: "Unsigned, stays until restart", store: "storeFirefox" },
  { id: "opera", name: "Opera", logo: "/browsers/opera.svg", build: "chrome", status: "Developer build", method: "Load unpacked" },
  { id: "arc", name: "Arc", logo: "/browsers/arc.svg", build: "chrome", status: "Developer build", method: "Load unpacked", store: "storeChrome" },
  { id: "safari", name: "Safari", logo: "/browsers/safari.svg", build: "safari-xcode", status: "Xcode project", method: "Build and sign on a Mac" },
];

export const STORE_NAME: Record<StoreKey, string> = { storeChrome: "Chrome Web Store", storeEdge: "Edge Add-ons", storeFirefox: "Firefox Add-ons" };

/** What a card or a logo needs to know, computed on the server from the release and /admin. */
export interface BrowserBuild {
  id: BrowserId;
  name: string;
  logo: string;
  status: string;
  method: string;
  file: string | null;
  href: string | null;
  size: string | null;
  sha256: string | null;
  storeUrl: string | null;
  storeName: string | null;
}
