import { NextResponse, type NextRequest } from "next/server";
import { activeDevice, offlineQueueKey } from "@/lib/auth/devices";
import { getCurrentUser } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/csrf";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Llave de cifrado de la cola sin conexión para el usuario en esta tableta (SEC-022, D-S15).
 * Solo para sesiones abiertas desde una tableta registrada. El navegador la importa como
 * CryptoKey no extraíble y la borra al cerrar sesión.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return denied(403, { error: "Origen no permitido." });
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "Inicia sesión." });
  const device = await activeDevice(user.deviceId);
  if (!device) return denied(403, { error: "Este equipo no es una tableta registrada." });
  return NextResponse.json(
    { key: offlineQueueKey(user.id, device.id).toString("base64url"), deviceId: device.id },
    { headers: { "Cache-Control": "no-store" } },
  );
}
