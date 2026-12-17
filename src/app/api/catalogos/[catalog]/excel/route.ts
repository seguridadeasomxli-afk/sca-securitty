import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { recentAuthRedirect } from "@/lib/auth/reauth";
import { quotaResponse } from "@/lib/security/limits";
import { denied } from "@/lib/security/anomalies";
import { writeAudit } from "@/lib/audit";
import { getCatalog } from "@/lib/catalogs/definitions";
import { catalogTemplateXlsx, catalogXlsx } from "@/lib/catalogs/excel";
import { entityName } from "@/lib/catalogs/service";

export const dynamic = "force-dynamic";

/** Exportación Excel de un catálogo (o su plantilla vacía) dentro del alcance del usuario (C5). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ catalog: string }> }) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  const def = getCatalog((await params).catalog);
  if (!def?.excel) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  if (!user.permissions.has(def.viewPermission)) return denied(403, { error: "Sin permiso" });
  const template = req.nextUrl.searchParams.get("plantilla") === "1";
  if (!template) {
    const stepUp = recentAuthRedirect(user, req);
    if (stepUp) return stepUp;
  }
  const limited = await quotaResponse(user.id, "export");
  if (limited) return limited;
  const buf = template ? await catalogTemplateXlsx(def, user) : await catalogXlsx(def, user);
  if (!template) await writeAudit({ userId: user.id, action: "EXPORT", entityType: entityName(def), entityId: null, after: { catalog: def.key, format: "xlsx" } });
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${def.key}${template ? "-plantilla" : ""}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
