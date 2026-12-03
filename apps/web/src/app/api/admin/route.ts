import { NextResponse } from "next/server";
import { getSettings, saveSettings, validate } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

// proxy.ts asks for Basic auth before any request reaches this route

export async function GET() {
  return NextResponse.json(getSettings());
}

export async function POST(req: Request) {
  try {
    const s = validate(await req.json());
    saveSettings(s);
    return NextResponse.json({ ok: true, settings: s });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
