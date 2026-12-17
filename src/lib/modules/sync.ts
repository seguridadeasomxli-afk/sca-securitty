import type { PrismaClient } from "@prisma/client";
import { MODULE_DEFS } from "./registry";
import { SYSTEM_TEMPLATES } from "./templates";
import { SYSTEM_CATALOGS } from "../custom-catalogs/system";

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

/** Crea o actualiza las plantillas del sistema (idempotente). */
export async function syncSystemTemplates(prisma: Pick<PrismaClient, "configTemplate" | "configTemplateItem">): Promise<number> {
  for (const t of SYSTEM_TEMPLATES) {
    const row = await prisma.configTemplate.upsert({
      where: { key: t.key },
      create: { key: t.key, name: t.name, description: t.description, system: true },
      update: { name: t.name, description: t.description, system: true, active: true },
    });
    await prisma.configTemplateItem.deleteMany({ where: { templateId: row.id } });
    await prisma.configTemplateItem.createMany({ data: t.items.map((i) => ({ templateId: row.id, moduleKey: i.moduleKey, state: i.state })) });
  }
  return SYSTEM_TEMPLATES.length;
}

/** Catálogos de sistema de los enums de clasificación (idempotente: no pisa etiquetas ni orden editados). */
export async function syncSystemCatalogs(prisma: Pick<PrismaClient, "customCatalog" | "customCatalogValue">): Promise<number> {
  for (const c of SYSTEM_CATALOGS) {
    const cat = await prisma.customCatalog.upsert({ where: { key: c.key }, create: { key: c.key, name: c.name, description: c.description, system: true }, update: { system: true } });
    const entries = Object.entries(c.labels);
    for (const [i, [code, label]] of entries.entries()) {
      await prisma.customCatalogValue.upsert({
        where: { catalogId_code: { catalogId: cat.id, code } },
        create: { catalogId: cat.id, code, label, systemCode: code, sortOrder: (i + 1) * 10 },
        update: {},
      });
    }
  }
  return SYSTEM_CATALOGS.length;
}
