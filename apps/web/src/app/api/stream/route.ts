/**
 * Server-sent events: every Lean Key transaction as it lands (vault opened, withdrawal, failed
 * attempt), from a logsSubscribe on the program. On connect, the latest events are replayed with
 * `replay: true` so a page can show the most recent real one.
 */
import { events, refresh, subscribe, type PublicEvent } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const enc = new TextEncoder();
  let unsubscribe = () => {};
  let ping: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream({
    async start(controller) {
      const send = (name: string, data: unknown) => {
        try {
          controller.enqueue(enc.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {}
      };
      send("hello", { at: Date.now() });
      unsubscribe = subscribe((e: PublicEvent) => send("event", { ...e, replay: false }));
      try {
        await refresh(15_000);
        const recent = events(undefined, 12).reverse();
        for (const e of recent) send("event", { ...e, replay: true });
      } catch (e) {
        send("problem", { message: e instanceof Error ? e.message : String(e) });
      }
      ping = setInterval(() => send("ping", { at: Date.now() }), 20_000);
      req.signal.addEventListener("abort", () => {
        unsubscribe();
        if (ping) clearInterval(ping);
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      unsubscribe();
      if (ping) clearInterval(ping);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}
