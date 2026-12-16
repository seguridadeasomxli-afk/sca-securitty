import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createDeviceChallenge } from "@/lib/auth/devices";
import { isSameOrigin } from "@/lib/csrf";
import { rateLimit } from "@/lib/rate-limit";
import { readBodyLimited } from "@/lib/security/limits";
import { clientIpFromHeaders } from "@/lib/request-meta";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ deviceId: z.string().min(1).max(40) });

/**
 * Reto de un solo uso para que la tableta registrada firme al iniciar sesión (SEC-005).
 * Público (antes del login): no revela si el dispositivo existe y está limitado por IP.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return denied(403, { error: "Origen no permitido." });
  const rl = await rateLimit(`device-challenge:${clientIpFromHeaders(req.headers) ?? "?"}`, 30, 60);
  if (!rl.allowed) return NextResponse.json({ error: "Demasiadas solicitudes." }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } });
  const raw = await readBodyLimited(req, 4096);
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    /* inválido */
  }
  const p = body.safeParse(json);
  if (!p.success) return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  const c = await createDeviceChallenge(p.data.deviceId);
  return NextResponse.json(c, { headers: { "Cache-Control": "no-store" } });
}
