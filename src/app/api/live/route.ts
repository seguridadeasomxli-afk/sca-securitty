import { type NextRequest } from "next/server";
import { getCurrentUser, loadUser, type CurrentUser } from "@/lib/auth/session";
import { validateSession } from "@/lib/auth/sessions";
import { subscribeLive } from "@/lib/realtime/bus";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Flujo SSE de cambios por sitio: el cliente recibe solo «qué cambió» y vuelve a pedir su
 * vista (snapshot) con sus propios permisos. `?sitios=a,b` limita a esos sitios.
 */
const LIVE_RECHECK_MS = 30_000;

const canStream = (u: CurrentUser) => (["monitor.view", "inside.view", "alerts.view", "muster.run", "shipping.view"] as const).some((p) => u.permissions.has(p));

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!canStream(user)) return denied(403, { error: "Sin permiso" });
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
        // CONFIG sin sitio = cambio de organización/plataforma/rol/usuario: lo reciben todos (solo «cambió»)
        const global = e.action === "RESYNC" || (e.action === "CONFIG" && !e.siteId);
        if (!global && (!e.siteId || (want && !want.has(e.siteId)))) return;
        send(`event: change\ndata: ${JSON.stringify({ action: e.action, entityType: e.entityType, siteId: e.siteId, at: e.at })}\n\n`);
      });
      const ping = setInterval(() => send(`: ping\n\n`), 20_000);
      // SEC-015: la conexión no conserva permisos viejos. Se revalida la sesión del servidor,
      // el usuario y su alcance; si cambió algo, se cierra (el cliente reconecta y se evalúa de nuevo).
      const recheck = setInterval(async () => {
        const fresh = (await validateSession(user.sid, user.id)) ? await loadUser(user.id) : null;
        const sameScope = fresh && JSON.stringify(fresh.siteIds) === JSON.stringify(user.siteIds);
        if (!fresh || fresh.mfaPending || !canStream(fresh) || !sameScope) {
          send(`event: revoked\ndata: {}\n\n`);
          cleanup();
          try {
            controller.close();
          } catch {
            /* ya cerrado */
          }
        }
      }, LIVE_RECHECK_MS);
      cleanup = () => {
        clearInterval(ping);
        clearInterval(recheck);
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
