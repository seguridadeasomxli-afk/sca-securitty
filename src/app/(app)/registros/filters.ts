import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { resolveSiteFilter } from "@/lib/rbac/scope";
import { siteDayRangeUtc } from "@/lib/time";

export const PAGE_SIZE = 50;
export const STATUS_VARIANT = { OPEN: "success", CLOSED: "secondary", DENIED: "destructive", EXIT_BLOCKED: "warning" } as const;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Sitios visibles, filtro por sitio y rango de fechas (en la zona del sitio) comunes a las pestañas de Registros. */
export async function recordFilters(user: CurrentUser, sp: { sitio?: string; desde?: string; hasta?: string; page?: string }) {
  const sites = await prisma.site.findMany({
    where: { deletedAt: null, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
  });
  const siteIds = resolveSiteFilter(user, sp.sitio) ?? sites.map((s) => s.id);
  const tz = sites.find((s) => s.id === sp.sitio)?.timezone ?? sites[0]?.timezone ?? "America/Mexico_City";
  const range = {
    ...(sp.desde && YMD.test(sp.desde) ? { gte: siteDayRangeUtc(sp.desde, tz).start } : {}),
    ...(sp.hasta && YMD.test(sp.hasta) ? { lt: siteDayRangeUtc(sp.hasta, tz).end } : {}),
  };
  const page = Math.max(1, Number(sp.page) || 1);
  return { sites, siteIds, range, page };
}

export function pageHref(base: string, sp: Record<string, string | undefined>) {
  return (p: number) => `${base}?${new URLSearchParams({ ...(Object.fromEntries(Object.entries(sp).filter(([, v]) => v)) as Record<string, string>), page: String(p) })}`;
}
