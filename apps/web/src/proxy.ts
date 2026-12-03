/**
 * Runs before every matched request: Basic auth for /admin and /api/admin (ADMIN_USER and
 * ADMIN_PASSWORD from .env), and a per-IP rate limit for the API.
 */
import { NextResponse, type NextRequest } from "next/server";

const buckets = new Map<string, { tokens: number; at: number }>();
const LIMITS: [RegExp, number, number][] = [
  // [path, requests per minute, burst]
  [/^\/api\/rpc/, 240, 60],
  [/^\/api\/stream/, 20, 6],
  [/^\/api\/admin/, 30, 10],
  [/^\/api\//, 120, 30],
];

function limited(ip: string, path: string): boolean {
  const rule = LIMITS.find(([re]) => re.test(path));
  if (!rule) return false;
  const [re, perMin, burst] = rule;
  const key = `${ip}|${re.source}`;
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: burst, at: now };
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 60_000) * perMin);
  b.at = now;
  if (b.tokens < 1) {
    buckets.set(key, b);
    return true;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 50_000) for (const [k, v] of buckets) if (now - v.at > 120_000) buckets.delete(k);
  return false;
}

function authorized(req: NextRequest): boolean {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  if (!user || !pass) return false;
  const h = req.headers.get("authorization") ?? "";
  if (!h.startsWith("Basic ")) return false;
  let decoded = "";
  try {
    decoded = atob(h.slice(6));
  } catch {
    return false;
  }
  const i = decoded.indexOf(":");
  const a = decoded.slice(0, i);
  const b = decoded.slice(i + 1);
  // constant-time enough for a short string compare
  const eq = (x: string, y: string) => x.length === y.length && [...x].reduce((d, c, k) => d | (c.charCodeAt(0) ^ y.charCodeAt(k)), 0) === 0;
  return eq(a, user) && eq(b, pass);
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/api/")) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
    if (limited(ip, path)) return NextResponse.json({ error: "Too many requests. Slow down a little." }, { status: 429, headers: { "retry-after": "10" } });
  }
  if (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/api/admin")) {
    if (!authorized(req)) {
      return new NextResponse("Authentication required.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="Lean Key admin", charset="UTF-8"' } });
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*", "/admin", "/admin/:path*"],
};
