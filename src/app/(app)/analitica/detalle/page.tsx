import { withSiteScope } from "@/lib/db";
import Link from "next/link";
import { ArrowLeft, X } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth/session";
import { DETAIL_PAGE_SIZE, VIEW_LABEL, detailRows } from "@/lib/analytics/detail";
import { drillChips, filterQuery, type DetailView } from "@/lib/analytics/filters";
import { analyticsScope, filterOptions } from "@/lib/analytics/scope";
import { cn } from "@/lib/utils";
import { FilterBar } from "../filter-bar";

export const metadata = { title: "Analítica · detalle" };
export const dynamic = "force-dynamic";

const VIEWS: DetailView[] = ["personas", "vehiculos", "carga", "alertas"];

export default async function DetallePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePagePermission("analytics.view");
  const sp = await searchParams;
  const vista: DetailView = VIEWS.includes(sp.vista as DetailView) ? (sp.vista as DetailView) : "personas";
  const page = Math.max(1, Number(sp.page) || 1);
  const { sites, siteIds, filter } = await analyticsScope(user, sp);
  const [{ total, rows, columns }, options] = await withSiteScope(user.siteIds, () => Promise.all([detailRows(vista, siteIds, filter, { page }), filterOptions(siteIds)]));
  const pages = Math.max(1, Math.ceil(total / DETAIL_PAGE_SIZE));
  const chips = drillChips(filter);
  const q = filterQuery(filter);
  const drillHidden = Object.fromEntries(chips.map((c) => [c.key, filter[c.key] as string | number | undefined]));

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Detalle · ${VIEW_LABEL[vista]}`}
        description={`${filter.desde} a ${filter.hasta} · ${total.toLocaleString("es-MX")} registro(s). Clic en un renglón para ver el detalle con evidencias.`}
        actions={
          <Link href={`/analitica?${q}`} className={buttonVariants({ variant: "outline" })}>
            <ArrowLeft /> Dashboard
          </Link>
        }
      />
      <div className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link key={v} href={`/analitica/detalle?vista=${v}&${q}`} className={buttonVariants({ variant: v === vista ? "default" : "outline", size: "sm" })}>
            {VIEW_LABEL[v]}
          </Link>
        ))}
      </div>
      <FilterBar
        action="/analitica/detalle"
        filter={filter}
        sites={sites}
        options={options}
        exportBase={`/api/analitica/detalle`}
        canExport={user.permissions.has("reports.export")}
        hidden={{ vista, ...drillHidden }}
      />
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="drill-chips">
          <span className="text-muted-foreground">Filtros de la gráfica:</span>
          {chips.map((c) => (
            <Link
              key={c.key}
              href={`/analitica/detalle?vista=${vista}&${filterQuery(filter, { [c.key]: undefined })}`}
              className="inline-flex items-center gap-1 rounded-full border bg-accent px-3 py-1 hover:border-destructive"
              title="Quitar"
            >
              {c.label} <X className="size-3.5" />
            </Link>
          ))}
        </div>
      )}
      <Card>
        <Table data-testid="detail-table">
          <TableHeader>
            <TableRow>
              {columns.map((c) => (
                <TableHead key={c.key}>{c.label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-10 text-center text-muted-foreground">
                  Sin registros con estos filtros.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer">
                {columns.map((c, i) => (
                  <TableCell key={c.key} className={cn(i === 0 && "whitespace-nowrap")}>
                    {i === 1 ? (
                      <Link href={r.href} className="font-medium text-primary hover:underline">
                        {r.cells[c.key] || "—"}
                      </Link>
                    ) : (
                      r.cells[c.key]
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination page={page} pages={pages} total={total} makeHref={(p) => `/analitica/detalle?vista=${vista}&${q}&page=${p}`} />
    </div>
  );
}
