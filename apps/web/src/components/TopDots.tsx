"use client";
/** A band of dots under the header on every page but the home page, whose hero has its own grid. */
import { usePathname } from "next/navigation";

export function TopDots() {
  const path = usePathname();
  if (path === "/") return null;
  return (
    <div
      className="dots pointer-events-none absolute inset-x-0 top-0 -z-10 h-[360px] [mask-image:linear-gradient(180deg,#000,transparent_85%),radial-gradient(70%_100%_at_80%_0%,#000,transparent)] [mask-composite:intersect] [-webkit-mask-composite:source-in]"
      aria-hidden="true"
    />
  );
}
