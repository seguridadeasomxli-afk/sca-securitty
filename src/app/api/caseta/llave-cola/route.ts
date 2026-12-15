import { NextResponse, type NextRequest } from "next/server";
import { activeDevice, offlineQueueKey } from "@/lib/auth/devices";
import { getCurrentUser } from "@/lib/auth/session";
import { isSameOrigin } from "@/lib/csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Llave de cifrado de la cola sin conexión para el usuario en esta tableta (SEC-022, D-S15).
 * Solo para sesiones abiertas desde una tableta registrada. El navegador la importa como
 * CryptoKey no extraíble y la borra al cerrar sesión.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Inicia sesión." }, { status: 401 });
  const device = await activeDevice(user.deviceId);
  if (!device) return NextResponse.json({ error: "Este equipo no es una tableta registrada." }, { status: 403 });
  return NextResponse.json(
    { key: offlineQueueKey(user.id, device.id).toString("base64url"), deviceId: device.id },
    { headers: { "Cache-Control": "no-store" } },
  );
}
