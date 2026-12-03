/**
 * The browser's RPC: a proxy with a method allowlist, so the RPC key in RPC_URL never reaches the
 * client. Reads, simulation and sendTransaction only; getProgramAccounts only on the Lean Key program.
 * Reads are cached for a moment and identical ones in flight are shared, so many visitors cost the
 * upstream RPC little; a 429 from upstream is retried with backoff before it reaches the browser.
 */
import { NextResponse } from "next/server";
import { PROGRAM, RPC_URL } from "@/lib/server/config";

export const dynamic = "force-dynamic";

const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getBalance", "getLatestBlockhash", "getBlockHeight", "getSlot",
  "getEpochInfo", "getFeeForMessage", "getMinimumBalanceForRentExemption", "getProgramAccounts",
  "getSignaturesForAddress", "getSignatureStatuses", "getTransaction", "getTokenAccountsByOwner",
  "getTokenAccountBalance", "getTokenSupply", "simulateTransaction", "sendTransaction", "getGenesisHash",
  "getVersion", "getRecentPrioritizationFees", "isBlockhashValid", "getHealth",
]);

interface Call { jsonrpc: "2.0"; id: unknown; method: string; params?: unknown[] }

function check(c: Call): string | null {
  if (!c || typeof c.method !== "string" || !ALLOWED.has(c.method)) return `method not allowed: ${String(c?.method)}`;
  if (c.method === "getProgramAccounts" && (!Array.isArray(c.params) || c.params[0] !== PROGRAM)) return "getProgramAccounts is only open for the Lean Key program";
  return null;
}

/** How long a result may be reused, per method (ms). 0: never cached. */
const TTL: Record<string, number> = {
  getTransaction: 3_600_000, // a confirmed transaction never changes (null results are not cached)
  getMinimumBalanceForRentExemption: 3_600_000,
  getGenesisHash: 3_600_000,
  getVersion: 60_000,
  getTokenSupply: 5_000,
  getRecentPrioritizationFees: 5_000,
  getProgramAccounts: 2_000,
  getSignaturesForAddress: 1_500,
  getTokenAccountsByOwner: 1_500,
  getAccountInfo: 1_000,
  getMultipleAccounts: 1_000,
  getBalance: 1_000,
  getTokenAccountBalance: 1_000,
  getEpochInfo: 1_000,
  getLatestBlockhash: 1_000,
  getBlockHeight: 600,
  getSlot: 600,
  getHealth: 2_000,
};

type G = { __twokeyRpcCache?: Map<string, { at: number; ttl: number; result: unknown }>; __twokeyRpcInflight?: Map<string, Promise<RpcOut>> };
const g = globalThis as unknown as G;
const cache = (g.__twokeyRpcCache ??= new Map());
const inflight = (g.__twokeyRpcInflight ??= new Map());
interface RpcOut { status: number; json: { result?: unknown; error?: unknown }[] | { result?: unknown; error?: unknown } | null; raw: string }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function methodsOf(body: string) {
  try {
    const j = JSON.parse(body);
    return (Array.isArray(j) ? j : [j]).map((c: { method?: string }) => c.method).join(",");
  } catch {
    return "?";
  }
}

async function upstream(body: string): Promise<RpcOut> {
  for (let attempt = 0; ; attempt++) {
    let r: Response;
    let raw: string;
    try {
      r = await fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      raw = await r.text();
    } catch (e) {
      // the upstream RPC did not answer (timeout, reset): retry, then say so
      if (attempt < 2) {
        await sleep(400 * 2 ** attempt);
        continue;
      }
      const message = `The RPC did not answer: ${e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)}`;
      return { status: 502, json: { error: { code: -32603, message } }, raw: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message } }) };
    }
    if (r.status === 429 && attempt < 5) {
      // public RPCs limit per method for a few seconds: wait it out here rather than in every browser
      const after = Number(r.headers.get("retry-after"));
      await sleep((Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 8_000) : Math.min(6_000, 600 * 2 ** attempt)) + Math.random() * 300);
      continue;
    }
    if (r.status === 429) console.warn(`[rpc] upstream still limiting after ${attempt + 1} tries: ${methodsOf(body)}`);
    let json: RpcOut["json"] = null;
    try {
      json = JSON.parse(raw);
    } catch {}
    return { status: r.status, json, raw };
  }
}

const keyOf = (c: Call) => `${c.method}:${JSON.stringify(c.params ?? [])}`;
function cached(c: Call): { result: unknown } | null {
  const hit = cache.get(keyOf(c));
  if (!hit || Date.now() - hit.at > hit.ttl) return null;
  return { result: hit.result };
}
function remember(c: Call, result: unknown) {
  const ttl = TTL[c.method] ?? 0;
  if (!ttl || result === null || result === undefined) return;
  cache.set(keyOf(c), { at: Date.now(), ttl, result });
  if (cache.size > 5_000) {
    const now = Date.now();
    for (const [k, v] of cache) if (now - v.at > v.ttl) cache.delete(k);
    if (cache.size > 5_000) cache.clear();
  }
}

/** One call: from the cache, from an identical call already in flight, or upstream. */
async function single(c: Call): Promise<{ status: number; payload: unknown }> {
  const hit = cached(c);
  if (hit) return { status: 200, payload: { jsonrpc: "2.0", id: c.id, ...hit } };
  const k = keyOf(c);
  const shareable = (TTL[c.method] ?? 0) > 0;
  let p = shareable ? inflight.get(k) : undefined;
  if (!p) {
    p = upstream(JSON.stringify({ jsonrpc: "2.0", id: 1, method: c.method, params: c.params ?? [] }));
    if (shareable) {
      inflight.set(k, p);
      p.finally(() => inflight.delete(k)).catch(() => {});
    }
  }
  const out = await p;
  const j = out.json as { result?: unknown; error?: unknown } | null;
  if (out.status !== 200 || !j) return { status: out.status, payload: j ?? { jsonrpc: "2.0", id: c.id, error: { code: -32603, message: out.raw.slice(0, 300) } } };
  if (j.error === undefined) remember(c, j.result);
  return { status: 200, payload: { ...j, id: c.id } };
}

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > 200_000) return NextResponse.json({ error: "request too large" }, { status: 413 });
  let body: Call | Call[];
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }, { status: 400 });
  }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length > 10) return NextResponse.json({ error: "at most 10 calls per batch" }, { status: 400 });
  for (const c of calls) {
    const bad = check(c);
    if (bad) return NextResponse.json({ jsonrpc: "2.0", id: c?.id ?? null, error: { code: -32601, message: bad } }, { status: 403 });
  }
  const headers = { "cache-control": "no-store" };
  if (!Array.isArray(body)) {
    const r = await single(body);
    return NextResponse.json(r.payload, { status: r.status, headers });
  }
  // a batch: cached calls answered here, the rest sent upstream as one batch
  const out: unknown[] = new Array(calls.length);
  const misses: number[] = [];
  calls.forEach((c, i) => {
    const hit = cached(c);
    if (hit) out[i] = { jsonrpc: "2.0", id: c.id, ...hit };
    else misses.push(i);
  });
  if (misses.length) {
    const r = await upstream(JSON.stringify(misses.map((i) => ({ ...calls[i], jsonrpc: "2.0" }))));
    if (r.status !== 200 || !Array.isArray(r.json)) return new NextResponse(r.raw, { status: r.status || 502, headers: { ...headers, "content-type": "application/json" } });
    const byId = new Map((r.json as { id?: unknown; result?: unknown; error?: unknown }[]).map((x) => [JSON.stringify(x.id), x]));
    for (const i of misses) {
      const x = byId.get(JSON.stringify(calls[i]!.id));
      out[i] = x ?? { jsonrpc: "2.0", id: calls[i]!.id, error: { code: -32603, message: "no answer for this call" } };
      if (x && x.error === undefined) remember(calls[i]!, x.result);
    }
  }
  return NextResponse.json(out, { headers });
}
