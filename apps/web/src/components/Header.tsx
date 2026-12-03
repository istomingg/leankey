import Link from "next/link";
import { getSettings } from "@/lib/server/settings";
import { browserBuilds } from "@/lib/server/browsers";
import { Mark } from "./Brand";
import { CaChip, ConnectButton, HeaderInstall, MobileMenu, NavLinks, ThemeToggle, XLink } from "./HeaderClient";

export function Header() {
  const s = getSettings();
  const builds = browserBuilds();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur-xl backdrop-saturate-150">
      <div className="relative mx-auto flex h-[68px] max-w-[1240px] items-center gap-6 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-3" aria-label="Lean Key home">
          <Mark size={34} />
          <span className="text-[21px] font-bold tracking-[-0.035em] text-heading">Lean <span className="text-key-a">Key</span></span>
        </Link>
        <NavLinks className="ml-8 hidden items-center gap-1 lg:flex" />
        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <div className="mr-1 hidden sm:block">
            <CaChip ca={s.ca} />
          </div>
          <div className="hidden sm:block">
            <XLink url={s.xUrl} />
          </div>
          <ThemeToggle />
          <HeaderInstall builds={builds} />
          <ConnectButton />
          <MobileMenu builds={builds} ca={s.ca} xUrl={s.xUrl} />
        </div>
      </div>
      {s.bannerText && <div className="bg-[linear-gradient(135deg,#0000ff,#2626ff)] px-5 py-2.5 text-center text-[13px] font-semibold uppercase tracking-[0.04em] text-white">{s.bannerText}</div>}
    </header>
  );
}
