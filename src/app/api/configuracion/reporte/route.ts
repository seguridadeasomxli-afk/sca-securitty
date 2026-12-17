import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { recentAuthRedirect } from "@/lib/auth/reauth";
import { quotaResponse } from "@/lib/security/limits";
import { denied } from "@/lib/security/anomalies";
import { writeAudit } from "@/lib/audit";
import { configReport, configReportPdf, configReportXlsx } from "@/lib/modules/report";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";

/** Reporte exportable de la configuración vigente (Excel o PDF), dentro del alcance del usuario. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return denied(401, { error: "No autenticado" });
  if (!user.permissions.has("config.view")) return denied(403, { error: "Sin permiso" });
  const stepUp = recentAuthRedirect(user, req);
  if (stepUp) return stepUp;
  const limited = await quotaResponse(user.id, "export");
  if (limited) return limited;
  const format = req.nextUrl.searchParams.get("formato") === "pdf" ? "pdf" : "xlsx";
  const report = await configReport(user);
  const meta = { generatedAt: formatSiteDateTime(new Date(), DEFAULT_TIMEZONE), generatedBy: user.name };
  const buf = format === "pdf" ? await configReportPdf(report, meta) : await configReportXlsx(report, meta);
  await writeAudit({ userId: user.id, action: "EXPORT", entityType: "ModuleConfig", entityId: null, after: { format, checkpoints: report.checkpoints.length, settings: report.settings.length } });
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="configuracion-vigente.${format}"`,
      "Cache-Control": "no-store",
    },
  });
}
