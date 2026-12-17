import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { resolveSiteFilter } from "@/lib/rbac/scope";
import { siteYmd } from "@/lib/time";
import { parseFilter, type AnalyticsFilter } from "./filters";
import { sitesWithAction } from "@/lib/modules/guards";

/** Sitios visibles, sitios del filtro y filtro normalizado (día de referencia en la zona del primer sitio). */
export async function analyticsScope(user: CurrentUser, sp: Record<string, unknown>, moduleKey: "analytics.dashboard" | "analytics.export" = "analytics.dashboard") {
  const all = await prisma.site.findMany({
    where: { deletedAt: null, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    select: { id: true, name: true, timezone: true },
    orderBy: { name: "asc" },
  });
  // Sitios con el módulo de analítica desactivado no se muestran (su historial se conserva)
  const enabled = new Set(await sitesWithAction(user, all.map((s) => s.id), moduleKey));
  const sites = all.filter((s) => enabled.has(s.id));
  const requested = typeof sp.sitio === "string" && sp.sitio ? sp.sitio : null;
  const resolved = resolveSiteFilter(user, requested);
  const siteIds = (resolved ?? sites.map((s) => s.id)).filter((id) => enabled.has(id));
  const tz = sites.find((s) => s.id === siteIds[0])?.timezone ?? "America/Mexico_City";
  const filter: AnalyticsFilter = parseFilter(sp, siteYmd(new Date(), tz));
  // Caseta fuera de los sitios del filtro: se ignora
  if (filter.caseta) {
    const cp = await prisma.checkpoint.findFirst({ where: { id: filter.caseta, siteId: { in: siteIds } }, select: { id: true } });
    if (!cp) filter.caseta = undefined;
  }
  return { sites, siteIds, filter };
}

/** Opciones de los filtros del dashboard. */
export async function filterOptions(siteIds: string[]) {
  const [checkpoints, shifts, companies, operations] = await Promise.all([
    prisma.checkpoint.findMany({
      where: { siteId: { in: siteIds }, deletedAt: null },
      select: { id: true, name: true, site: { select: { name: true } } },
      orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.shift.findMany({ where: { siteId: { in: siteIds }, active: true }, select: { name: true, startTime: true }, orderBy: { startTime: "asc" } }),
    prisma.company.findMany({ where: { deletedAt: null }, select: { id: true, legalName: true }, orderBy: { legalName: "asc" } }),
    prisma.operationType.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    checkpoints: checkpoints.map((c) => ({ id: c.id, name: `${c.site.name} · ${c.name}` })),
    shifts: [...new Set(shifts.map((s) => s.name))],
    companies: companies.map((c) => ({ id: c.id, name: c.legalName })),
    operations,
  };
}
