import { withSiteScope } from "@/lib/db";
import type { NextRequest } from "next/server";
import { dashboardPdf, dashboardXlsx } from "@/lib/analytics/export";
import { exportContext, exportMeta, fileResponse } from "@/lib/analytics/export-route";
import { dashboard } from "@/lib/analytics/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dashboard de analítica en Excel o PDF, con los filtros de la URL. */
export async function GET(req: NextRequest) {
  const ctx = await exportContext(req);
  if ("error" in ctx) return ctx.error;
  const { user, format, filter, siteIds, sites } = ctx;
  const data = await withSiteScope(user.siteIds, () => dashboard(siteIds, filter));
  const meta = await exportMeta("Analítica de accesos", user, filter, siteIds, sites);
  const buf = format === "pdf" ? await dashboardPdf(data, meta) : await dashboardXlsx(data, meta);
  return fileResponse(user, buf, format, `analitica-${filter.desde}-a-${filter.hasta}`, { kind: "dashboard", filter });
}
