import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { subscribeLive } from "@/lib/realtime/bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Flujo SSE de cambios por sitio: el cliente recibe solo «qué cambió» y vuelve a pedir su
 * vista (snapshot) con sus propios permisos. `?sitios=a,b` limita a esos sitios.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!(["monitor.view", "inside.view", "alerts.view", "muster.run"] as const).some((p) => user.permissions.has(p))) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const allowed = user.siteIds;
  const requested = (req.nextUrl.searchParams.get("sitios") ?? "").split(",").filter(Boolean);
  const sites = requested.length ? requested.filter((s) => !allowed || allowed.includes(s)) : allowed;
  const want = sites ? new Set(sites) : null; // null = todos (alcance de organización)

  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      send(`retry: 3000\n: conectado\n\n`);
      const unsub = subscribeLive((e) => {
        if (e.action !== "RESYNC" && (!e.siteId || (want && !want.has(e.siteId)))) return;
        send(`event: change\ndata: ${JSON.stringify({ action: e.action, entityType: e.entityType, siteId: e.siteId, at: e.at })}\n\n`);
      });
      const ping = setInterval(() => send(`: ping\n\n`), 20_000);
      cleanup = () => {
        clearInterval(ping);
        unsub();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          /* ya cerrado */
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
