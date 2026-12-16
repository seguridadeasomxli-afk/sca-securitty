import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { PERSON_TYPE } from "@/lib/labels";
import { musterDetail } from "@/lib/muster/queries";
import { musterPdf } from "@/lib/muster/pdf";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reporte de evacuación en PDF (lista con estado del pase de lista). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!user.permissions.has("muster.run")) return denied(403, { error: "Sin permiso" });
  const { id } = await params;
  const detail = await musterDetail(id);
  if (!detail || (user.siteIds && !user.siteIds.includes(detail.site.id))) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const pdf = await musterPdf(detail, (t) => PERSON_TYPE[t] ?? t);
  await writeAudit({ userId: user.id, action: "EXPORT", entityType: "MusterEvent", entityId: id, after: { format: "pdf", rows: detail.rows.length } });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="evacuacion-${detail.startedAt.slice(0, 10)}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
