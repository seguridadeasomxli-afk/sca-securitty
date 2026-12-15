import { PageHeader } from "@/components/app/page-header";
import { requirePagePermission } from "@/lib/auth/session";
import { dashboard } from "@/lib/analytics/queries";
import { analyticsScope, filterOptions } from "@/lib/analytics/scope";
import { DashboardView } from "./dashboard-view";
import { FilterBar } from "./filter-bar";

export const metadata = { title: "Analítica" };
export const dynamic = "force-dynamic";

export default async function AnaliticaPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requirePagePermission("analytics.view");
  const sp = await searchParams;
  const { sites, siteIds, filter } = await analyticsScope(user, sp);
  const [data, options] = await Promise.all([dashboard(siteIds, filter), filterOptions(siteIds)]);
  return (
    <div className="space-y-4">
      <PageHeader title="Analítica" description={`${filter.desde} a ${filter.hasta}. Clic en cualquier gráfica o indicador para ver los registros.`} />
      <FilterBar
        action="/analitica"
        filter={filter}
        sites={sites}
        options={options}
        exportBase="/api/analitica/exportar"
        canExport={user.permissions.has("reports.export")}
      />
      <DashboardView data={data} filter={filter} />
    </div>
  );
}
