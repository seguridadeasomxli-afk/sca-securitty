import { withSiteScope } from "@/lib/db";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { monitorSnapshot } from "@/lib/monitor/queries";
import { monitorSites } from "@/lib/monitor/scope";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Vista actual del monitor (la pide el cliente al recibir un aviso por SSE). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!user.permissions.has("monitor.view")) return denied(403, { error: "Sin permiso" });
  const { selected } = await monitorSites(user, req.nextUrl.searchParams.get("sitio"));
  if (!selected.length) return NextResponse.json({ error: "Sin sitios" }, { status: 404 });
  return NextResponse.json(await withSiteScope(user.siteIds, () => monitorSnapshot(selected)), { headers: { "Cache-Control": "no-store" } });
}
