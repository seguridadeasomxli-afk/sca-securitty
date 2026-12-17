import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { sitesWithActions } from "@/lib/modules/guards";

/**
 * Sitios que muestra el monitor. `sitio=todos` (o vacío para quien tiene permiso
 * multi-sitio) agrega todos los sitios de su alcance; si no, uno solo.
 */
export async function monitorSites(user: CurrentUser, requested?: string | null) {
  const all = await prisma.site.findMany({
    where: { deletedAt: null, active: true, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true, timezone: true },
  });
  // Módulos: monitor por sitio y vista multi-sitio (configuración de módulos)
  const ids = all.map((s) => s.id);
  const on = await sitesWithActions(user, ids, ["monitor.site", "monitor.multisite"]);
  const siteOn = new Set(on.get("monitor.site"));
  const available = all.filter((s) => siteOn.has(s.id));
  const multiOn = new Set(on.get("monitor.multisite"));
  const multiSites = available.filter((s) => multiOn.has(s.id));
  const multi = user.permissions.has("monitor.multisite") && multiSites.length > 1;
  let selected: string[];
  if (requested && requested !== "todos" && available.some((s) => s.id === requested)) selected = [requested];
  else if (multi && (!requested || requested === "todos")) selected = multiSites.map((s) => s.id);
  else selected = available.slice(0, 1).map((s) => s.id);
  return { available, selected, multi };
}
