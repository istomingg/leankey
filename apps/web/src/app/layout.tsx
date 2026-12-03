import type { Metadata, Viewport } from "next";
import { Fira_Code, Open_Sans } from "next/font/google";
import "./globals.css";
import { withdrawCu } from "@/lib/server/release";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { TopDots } from "@/components/TopDots";
import { NETWORK, PROGRAM, SITE_URL } from "@/lib/server/config";
import { getSettings } from "@/lib/server/settings";

const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-open", display: "swap" });
const fira = Fira_Code({ subsets: ["latin"], variable: "--font-fira", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Lean Key: Two keys. One vault. Nothing to steal.", template: "%s · Lean Key" },
  description:
    "A non-custodial Solana vault that needs your wallet's signature and a post-quantum hash signature for every withdrawal. Formally verified in Lean.",
  openGraph: { type: "website", siteName: "Lean Key" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9fbfd" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
};

// set the theme before first paint: Paper unless the visitor chose Vault
const THEME_SCRIPT = `try{var t=localStorage.getItem("twokey-theme");if(t==="vault"||t==="paper")document.documentElement.dataset.theme=t}catch(e){}`;

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const s = getSettings();
  return (
    <html lang="en" className={`${openSans.variable} ${fira.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-on-ink">
          Skip to content
        </a>
        <Providers config={{ network: NETWORK, programId: PROGRAM, mainnetLimitSol: s.mainnetLimitSol, siteUrl: SITE_URL, withdrawCu: withdrawCu() }}>
          <Header />
          <main id="main" className="relative isolate">
            <TopDots />
            {children}
          </main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
