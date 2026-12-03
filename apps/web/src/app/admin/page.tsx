import type { Metadata } from "next";
import { AdminForm } from "@/components/AdminForm";
import { getSettings } from "@/lib/server/settings";
import { NETWORK, PROGRAM } from "@/lib/server/config";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };

// proxy.ts asks for Basic auth (ADMIN_USER / ADMIN_PASSWORD) before this page renders
export default function AdminPage() {
  const s = getSettings();
  return (
    <div className="mx-auto max-w-[1280px] px-5 pt-14 sm:px-8">
      <div className="eyebrow">Admin · {NETWORK}</div>
      <h1 className="display mt-3 text-[44px]">Site settings</h1>
      <p className="mt-2 max-w-[640px] text-[14px] text-muted">Stored in data/settings.json on the server. Program {PROGRAM || "not set"}. Nothing here touches keys or the chain.</p>
      <div className="mt-8">
        <AdminForm initial={s as unknown as Record<string, string | number>} />
      </div>
    </div>
  );
}
