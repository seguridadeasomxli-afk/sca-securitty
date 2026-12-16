import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { recentAuthRedirect } from "@/lib/auth/reauth";
import { quotaResponse } from "@/lib/security/limits";
import { writeAudit } from "@/lib/audit";
import { buildSignedAuditExport } from "@/lib/security/audit-export";
import { denied } from "@/lib/security/anomalies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ymd = /^\d{4}-\d{2}-\d{2}$/;

/** Bitácora firmada (Ed25519) para auditores. Permiso `audit.view`; queda auditada como EXPORT. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!user.permissions.has("audit.view")) return denied(403, { error: "Sin permiso" });
  const stepUp = recentAuthRedirect(user, req);
  if (stepUp) return stepUp;
  const limited = await quotaResponse(user.id, "export");
  if (limited) return limited;
  const sp = req.nextUrl.searchParams;
  const desde = sp.get("desde") ?? "";
  const hasta = sp.get("hasta") ?? "";
  if (!ymd.test(desde) || !ymd.test(hasta) || desde > hasta) return NextResponse.json({ error: "Rango de fechas inválido (AAAA-MM-DD)." }, { status: 400 });
  const from = new Date(`${desde}T00:00:00Z`);
  const to = new Date(new Date(`${hasta}T00:00:00Z`).getTime() + 86_400_000);
  const doc = await buildSignedAuditExport(from, to, `${user.username} (${user.id})`);
  await writeAudit({ userId: user.id, action: "EXPORT", entityType: "AuditLog", after: { kind: "signed-audit", desde, hasta, filas: doc.manifiesto.filas, sha256: doc.manifiesto.sha256Filas } });
  return new NextResponse(JSON.stringify(doc, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="bitacora-${desde}-a-${hasta}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
