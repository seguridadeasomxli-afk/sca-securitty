import { withSiteScope } from "@/lib/db";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { monitorSnapshot } from "@/lib/monitor/queries";
import { monitorSites } from "@/lib/monitor/scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Vista actual del monitor (la pide el cliente al recibir un aviso por SSE). */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!user.permissions.has("monitor.view")) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const { selected } = await monitorSites(user, req.nextUrl.searchParams.get("sitio"));
  if (!selected.length) return NextResponse.json({ error: "Sin sitios" }, { status: 404 });
  return NextResponse.json(await withSiteScope(user.siteIds, () => monitorSnapshot(selected)), { headers: { "Cache-Control": "no-store" } });
}
