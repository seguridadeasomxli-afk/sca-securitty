import { withSiteScope } from "@/lib/db";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { BASE_KEYS } from "@/lib/analytics/filters";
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
  const [data, options] = await withSiteScope(user.siteIds, () => Promise.all([dashboard(siteIds, filter), filterOptions(siteIds)]));
  const scheduleQuery = new URLSearchParams([["nuevo", "1"], ...BASE_KEYS.flatMap((k) => (filter[k] ? [[k, String(filter[k])]] : []))]).toString();
  return (
    <div className="space-y-4">
      <PageHeader
        title="Analítica"
        description={`${filter.desde} a ${filter.hasta}. Clic en cualquier gráfica o indicador para ver los registros.`}
        actions={
          user.permissions.has("reports.schedule") && (
            <Link href={`/analitica/reportes?${scheduleQuery}`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="schedule-report">
              <CalendarClock /> Programar envío
            </Link>
          )
        }
      />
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
