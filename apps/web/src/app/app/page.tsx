import type { Metadata } from "next";
import { SectionHead } from "@/components/Brand";
import { AppClient } from "@/components/app/AppClient";

export const metadata: Metadata = { title: "App", description: "Open a Lean Key vault, deposit, and withdraw with two signatures." };

export default function AppPage() {
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <SectionHead eyebrow="Vaults" title="App" />
      <div className="mt-10">
        <AppClient />
      </div>
    </div>
  );
}
