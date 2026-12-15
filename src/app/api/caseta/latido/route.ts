import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth/auth";
import { activeDevice, markDeviceSeen } from "@/lib/auth/devices";
import { checkSession } from "@/lib/auth/sessions";
import { isSameOrigin } from "@/lib/csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Latido de la tableta (D-S03): marca contacto para detectar cortes de conexión reales. No
 * cuenta como actividad del usuario (no renueva la inactividad de la sesión).
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Origen no permitido." }, { status: 403 });
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ status: "auth" }, { status: 401 });
  const s = await checkSession(session.user.sid, session.user.id, Date.now(), { touch: false });
  if (!s) return NextResponse.json({ status: "auth" }, { status: 401 });
  if (!s.deviceId || !(await activeDevice(s.deviceId))) return NextResponse.json({ status: "no-device" });
  await markDeviceSeen(s.deviceId);
  return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
