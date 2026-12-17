import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { recentAuthRedirect } from "@/lib/auth/reauth";
import { quotaResponse } from "@/lib/security/limits";
import { writeAudit } from "@/lib/audit";
import { formatSiteDateTime } from "@/lib/time";
import { describeFilter } from "./describe";
import type { AnalyticsFilter } from "./filters";
import { analyticsScope } from "./scope";
import { denied } from "@/lib/security/anomalies";

export const PDF_MAX_ROWS = 5_000;

/** Autenticación, permisos y alcance comunes a las exportaciones. */
export async function exportContext(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return { error: denied(401, { error: "No autenticado" }) };
  if (!user.permissions.has("analytics.view") || !user.permissions.has("reports.export")) return { error: denied(403, { error: "Sin permiso" }) };
  const stepUp = recentAuthRedirect(user, req); // SEC-021: exportación masiva → identidad reciente
  if (stepUp) return { error: stepUp };
  const limited = await quotaResponse(user.id, "export"); // SEC-027
  if (limited) return { error: limited };
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const format = sp.formato === "pdf" ? "pdf" : "xlsx";
  const scope = await analyticsScope(user, sp, "analytics.export");
  if (scope.siteIds.length === 0) return { error: denied(403, { error: "La exportación de analítica está desactivada en la configuración de módulos." }) };
  return { user, sp, format, ...scope } as const;
}

export async function exportMeta(title: string, user: CurrentUser, filter: AnalyticsFilter, siteIds: string[], sites: { id: string; timezone: string }[]) {
  const tz = sites.find((s) => s.id === siteIds[0])?.timezone ?? "America/Mexico_City";
  return { title, filters: await describeFilter(filter, siteIds), generatedAt: formatSiteDateTime(new Date(), tz), generatedBy: user.name };
}

export async function fileResponse(user: CurrentUser, buf: Buffer, format: "pdf" | "xlsx", base: string, audit: Record<string, unknown>) {
  await writeAudit({ userId: user.id, action: "EXPORT", entityType: "Analytics", entityId: null, after: { format, ...audit } });
  const name = `${base}.${format}`;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
