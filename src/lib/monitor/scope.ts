import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

/**
 * Sitios que muestra el monitor. `sitio=todos` (o vacío para quien tiene permiso
 * multi-sitio) agrega todos los sitios de su alcance; si no, uno solo.
 */
export async function monitorSites(user: CurrentUser, requested?: string | null) {
  const available = await prisma.site.findMany({
    where: { deletedAt: null, active: true, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true, timezone: true },
  });
  const multi = user.permissions.has("monitor.multisite") && available.length > 1;
  let selected: string[];
  if (requested && requested !== "todos" && available.some((s) => s.id === requested)) selected = [requested];
  else if (multi && (!requested || requested === "todos")) selected = available.map((s) => s.id);
  else selected = available.slice(0, 1).map((s) => s.id);
  return { available, selected, multi };
}
