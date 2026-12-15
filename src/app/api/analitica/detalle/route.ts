import { withSiteScope } from "@/lib/db";
import type { NextRequest } from "next/server";
import { EXPORT_MAX_ROWS, VIEW_LABEL, detailRows } from "@/lib/analytics/detail";
import { detailPdf, detailXlsx } from "@/lib/analytics/export";
import { PDF_MAX_ROWS, exportContext, exportMeta, fileResponse } from "@/lib/analytics/export-route";
import type { DetailView } from "@/lib/analytics/filters";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VIEWS: DetailView[] = ["personas", "vehiculos", "carga", "alertas"];

/** Listado de drill-down en Excel (hasta 20 000) o PDF (hasta 5 000 renglones). */
export async function GET(req: NextRequest) {
  const ctx = await exportContext(req);
  if ("error" in ctx) return ctx.error;
  const { user, format, filter, siteIds, sites, sp } = ctx;
  const vista: DetailView = VIEWS.includes(sp.vista as DetailView) ? (sp.vista as DetailView) : "personas";
  const { total, rows: all, columns } = await withSiteScope(user.siteIds, () => detailRows(vista, siteIds, filter, { all: true }));
  const limit = format === "pdf" ? PDF_MAX_ROWS : EXPORT_MAX_ROWS;
  const rows = all.slice(0, limit);
  const truncated = total > rows.length;
  const meta = await exportMeta(`Registros · ${VIEW_LABEL[vista]}`, user, filter, siteIds, sites);
  const buf = format === "pdf" ? await detailPdf(columns, rows, meta, truncated) : await detailXlsx(columns, rows, meta, truncated);
  return fileResponse(user, buf, format, `${vista}-${filter.desde}-a-${filter.hasta}`, { kind: "detail", vista, rows: rows.length, total, filter });
}
