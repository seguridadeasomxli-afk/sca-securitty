import { NextResponse, type NextRequest } from "next/server";
import { webauthnLoginOptions } from "@/lib/auth/mfa";
import { isSameOrigin } from "@/lib/csrf";
import { rateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders } from "@/lib/request-meta";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";

/**
 * Reto de un solo uso para iniciar sesión con passkey (segundo paso del login, SEC-007).
 * No recibe usuario ni devuelve credenciales: no revela qué cuentas tienen passkeys.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return denied(403, { error: "Origen no permitido" });
  const rl = await rateLimit(`webauthn-options:${clientIpFromHeaders(req.headers) ?? "?"}`, 30, 300);
  if (!rl.allowed) return NextResponse.json({ error: "Demasiadas solicitudes" }, { status: 429 });
  return NextResponse.json(await webauthnLoginOptions(), { headers: { "Cache-Control": "no-store" } });
}
