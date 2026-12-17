import type { PrismaClient } from "@prisma/client";
import { MODULE_DEFS } from "./registry";

/**
 * Sincroniza el registro de código con la tabla `modules` (seed y `db:bootstrap`).
 * Upsert por clave; lo que ya no está en el código se marca `retiredAt` (nunca se borra:
 * la configuración e historial lo referencian). Padres primero por la llave foránea.
 */
export async function syncModules(prisma: Pick<PrismaClient, "module">): Promise<{ upserted: number; retired: number }> {
  const ordered = [...MODULE_DEFS].sort((a, b) => Number(a.parentKey !== null) - Number(b.parentKey !== null));
  for (const d of ordered) {
    const data = {
      parentKey: d.parentKey,
      name: d.name,
      description: d.description,
      icon: d.icon,
      sortOrder: d.sortOrder,
      scope: d.scope,
      dependsOn: [...d.dependsOn],
      permissions: [...d.permissions],
      mandatory: d.mandatory,
      defaultEnabled: d.defaultEnabled,
      closesOpen: d.closesOpen,
      retiredAt: null,
    };
    await prisma.module.upsert({ where: { key: d.key }, create: { key: d.key, ...data }, update: data });
  }
  const keys = MODULE_DEFS.map((d) => d.key);
  const retired = await prisma.module.updateMany({ where: { key: { notIn: keys }, retiredAt: null }, data: { retiredAt: new Date() } });
  return { upserted: ordered.length, retired: retired.count };
}
