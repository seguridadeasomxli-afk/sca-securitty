import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { writeAudit } from "@/lib/audit";
import { catalogInput, dataSchema, fieldInput, valueInput, type FieldDefLite, type FieldValidation } from "./schema";

/**
 * Constructor de catálogos (C6). Crear catálogos y campos: `config.build` (solo superadministrador).
 * Valores: `config.manage` dentro de los sitios del usuario (globales: alcance de toda la organización).
 * Todo cambio deja historial (config_changes) y bitácora. Baja solo lógica.
 */
export class CustomCatalogError extends Error {}

const need = (user: CurrentUser, p: "config.build" | "config.manage" | "config.view") => {
  if (!user.permissions.has(p)) throw new ForbiddenError();
};
const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;

export async function listCustomCatalogs() {
  return prisma.customCatalog.findMany({ orderBy: [{ system: "asc" }, { name: "asc" }], include: { _count: { select: { values: true, fields: true } }, parentCatalog: { select: { key: true, name: true } } } });
}

export async function getCustomCatalog(key: string) {
  return prisma.customCatalog.findUnique({ where: { key }, include: { fields: { orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }, parentCatalog: { select: { id: true, key: true, name: true } } } });
}

async function change(tx: Prisma.TransactionClient, user: CurrentUser, entityType: string, entityId: string, action: string, before: unknown, after: unknown, reason: string, siteId: string | null = null) {
  await tx.configChange.create({ data: { userId: user.id, entityType, entityId, action, before: before ? json(before) : undefined, after: after ? json(after) : undefined, reason, siteId } });
  await writeAudit({ userId: user.id, action: action === "CREATE" ? "CREATE" : action === "DELETE" ? "DELETE" : "UPDATE", entityType, entityId, before: before ?? null, after: after ?? null }, tx);
}

export async function saveCustomCatalog(user: CurrentUser, raw: unknown) {
  need(user, "config.build");
  const p = catalogInput.parse(raw);
  return prisma.$transaction(async (tx) => {
    const before = p.id ? await tx.customCatalog.findUnique({ where: { id: p.id } }) : null;
    if (p.id && !before) throw new CustomCatalogError("El catálogo no existe.");
    if (before && before.key !== p.key) throw new CustomCatalogError("La clave del catálogo no cambia una vez creada.");
    if (before?.system && (p.scope !== before.scope || (p.parentCatalogId ?? null) !== before.parentCatalogId)) throw new CustomCatalogError("Catálogo del sistema: solo cambian nombre y descripción.");
    if (p.parentCatalogId) {
      if (p.parentCatalogId === p.id) throw new CustomCatalogError("Un catálogo no puede ser su propio padre.");
      const parent = await tx.customCatalog.findUnique({ where: { id: p.parentCatalogId } });
      if (!parent) throw new CustomCatalogError("El catálogo padre no existe.");
      if (parent.parentCatalogId === p.id) throw new CustomCatalogError("La jerarquía no puede ser circular.");
    }
    if (before && before.scope !== p.scope && (await tx.customCatalogValue.count({ where: { catalogId: before.id } }))) throw new CustomCatalogError("El alcance no cambia cuando ya hay valores.");
    const data = { name: p.name, description: p.description, scope: p.scope, parentCatalogId: p.parentCatalogId ?? null };
    const saved = before ? await tx.customCatalog.update({ where: { id: before.id }, data }) : await tx.customCatalog.create({ data: { key: p.key, ...data } });
    await change(tx, user, "CustomCatalog", saved.key, before ? "UPDATE" : "CREATE", before, saved, before ? "Edición de catálogo" : "Nuevo catálogo");
    return saved;
  });
}

export async function saveCustomField(user: CurrentUser, catalogKey: string, raw: unknown) {
  need(user, "config.build");
  const p = fieldInput.parse(raw);
  return prisma.$transaction(async (tx) => {
    const cat = await tx.customCatalog.findUnique({ where: { key: catalogKey } });
    if (!cat) throw new CustomCatalogError("El catálogo no existe.");
    if (cat.system) throw new CustomCatalogError("Los catálogos del sistema no llevan campos adicionales.");
    if (p.listCatalogKey) {
      if (p.listCatalogKey === catalogKey) throw new CustomCatalogError("Una lista no puede apuntar a su propio catálogo.");
      if (!(await tx.customCatalog.findUnique({ where: { key: p.listCatalogKey } }))) throw new CustomCatalogError("El catálogo de la lista no existe.");
    }
    const before = p.id ? await tx.customCatalogField.findFirst({ where: { id: p.id, catalogId: cat.id } }) : null;
    if (p.id && !before) throw new CustomCatalogError("El campo no existe.");
    const used = (await tx.customCatalogValue.count({ where: { catalogId: cat.id } })) > 0;
    if (before && used && (before.key !== p.key || before.type !== p.type)) throw new CustomCatalogError("Con valores capturados, la clave y el tipo del campo no cambian (crea un campo nuevo).");
    if (!before && used && p.required) throw new CustomCatalogError("Con valores capturados, un campo nuevo no puede ser obligatorio.");
    const data = { key: p.key, label: p.label, type: p.type, required: p.required, validation: p.validation ? json(p.validation) : Prisma.JsonNull, listCatalogKey: p.type === "LIST" ? (p.listCatalogKey ?? null) : null, sortOrder: p.sortOrder, personalData: p.personalData };
    const saved = before ? await tx.customCatalogField.update({ where: { id: before.id }, data }) : await tx.customCatalogField.create({ data: { catalogId: cat.id, ...data } });
    await tx.customCatalog.update({ where: { id: cat.id }, data: { schemaVersion: { increment: 1 } } });
    await change(tx, user, "CustomCatalogField", `${cat.key}.${saved.key}`, before ? "UPDATE" : "CREATE", before, saved, before ? "Edición de campo" : "Nuevo campo");
    return saved;
  }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new CustomCatalogError("Ya existe un campo con esa clave.");
    throw e;
  });
}

export async function deactivateCustomField(user: CurrentUser, catalogKey: string, fieldId: string) {
  need(user, "config.build");
  await prisma.$transaction(async (tx) => {
    const f = await tx.customCatalogField.findFirst({ where: { id: fieldId, catalog: { key: catalogKey } } });
    if (!f) throw new CustomCatalogError("El campo no existe.");
    await tx.customCatalogField.update({ where: { id: f.id }, data: { active: false, required: false } });
    await tx.customCatalog.update({ where: { id: f.catalogId }, data: { schemaVersion: { increment: 1 } } });
    await change(tx, user, "CustomCatalogField", `${catalogKey}.${f.key}`, "DELETE", f, { active: false }, "Baja de campo");
  });
}

/** Definiciones de campos activos (con códigos válidos de las listas). */
export async function fieldDefs(catalogId: string): Promise<FieldDefLite[]> {
  const fields = await prisma.customCatalogField.findMany({ where: { catalogId, active: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return Promise.all(
    fields.map(async (f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      required: f.required,
      validation: (f.validation as FieldValidation | null) ?? null,
      listCodes: f.listCatalogKey ? (await prisma.customCatalogValue.findMany({ where: { catalog: { key: f.listCatalogKey }, active: true }, select: { code: true } })).map((v) => v.code) : undefined,
    })),
  );
}

export async function listCustomValues(user: CurrentUser, catalogId: string) {
  return prisma.customCatalogValue.findMany({
    where: { catalogId, ...(user.siteIds ? { OR: [{ siteId: null }, { siteId: { in: user.siteIds } }] } : {}) },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    include: { parentValue: { select: { label: true } } },
    take: 2000,
  });
}

export async function saveCustomValue(user: CurrentUser, catalogKey: string, id: string | null, raw: unknown) {
  if (!user.permissions.has("config.manage") && !user.permissions.has("config.build")) throw new ForbiddenError();
  const p = valueInput.parse(raw);
  const cat = await prisma.customCatalog.findUnique({ where: { key: catalogKey } });
  if (!cat || !cat.active) throw new CustomCatalogError("El catálogo no existe.");
  // Alcance
  const siteId = cat.scope === "SITE" ? (p.siteId ?? null) : null;
  if (cat.scope === "SITE" && !siteId) throw new CustomCatalogError("Este catálogo es por sitio: elige el sitio del valor.");
  if (siteId && user.siteIds && !user.siteIds.includes(siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
  if (!siteId && user.siteIds) throw new ForbiddenError("Los valores para todos los sitios los administra un usuario con alcance de toda la organización.");
  const data = dataSchema(await fieldDefs(cat.id)).parse(p.data);
  if (cat.parentCatalogId) {
    if (!p.parentValueId) throw new CustomCatalogError("Elige el valor padre.");
    const parent = await prisma.customCatalogValue.findFirst({ where: { id: p.parentValueId, catalogId: cat.parentCatalogId } });
    if (!parent) throw new CustomCatalogError("El valor padre no pertenece al catálogo padre.");
  } else if (p.parentValueId) throw new CustomCatalogError("Este catálogo no tiene jerarquía.");
  try {
    return await prisma.$transaction(async (tx) => {
      const before = id ? await tx.customCatalogValue.findFirst({ where: { id, catalogId: cat.id, ...(user.siteIds ? { siteId: { in: user.siteIds } } : {}) } }) : null;
      if (id && !before) throw new ForbiddenError("El valor no existe o no tienes acceso.");
      if (before?.systemCode && before.code !== p.code) throw new CustomCatalogError("Valor del sistema: su código no cambia.");
      if (before?.systemCode && !p.active) {
        const others = await tx.customCatalogValue.count({ where: { catalogId: cat.id, active: true, id: { not: before.id } } });
        if (!others) throw new CustomCatalogError("Debe quedar al menos un valor activo.");
      }
      const row = { code: p.code, label: p.label, sortOrder: p.sortOrder, parentValueId: p.parentValueId ?? null, siteId, active: p.active, data: json(data), schemaVersion: cat.schemaVersion };
      const saved = before ? await tx.customCatalogValue.update({ where: { id: before.id }, data: row }) : await tx.customCatalogValue.create({ data: { catalogId: cat.id, ...row } });
      await change(tx, user, "CustomCatalogValue", `${cat.key}|${saved.code}`, before ? "UPDATE" : "CREATE", before, saved, before ? "Edición de valor" : "Nuevo valor", siteId);
      return saved;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new CustomCatalogError("Ya existe un valor con ese código.");
    throw e;
  }
}

/** Valores activos de un catálogo (para listas de formularios), en su orden y alcance. */
export async function customOptions(catalogKey: string, siteId?: string | null): Promise<{ value: string; label: string; parent: string | null }[]> {
  const rows = await prisma.customCatalogValue.findMany({
    where: { catalog: { key: catalogKey, active: true }, active: true, OR: [{ siteId: null }, ...(siteId ? [{ siteId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { code: true, label: true, systemCode: true, parentValue: { select: { code: true } } },
  });
  return rows.map((r) => ({ value: r.systemCode ?? r.code, label: r.label, parent: r.parentValue?.code ?? null }));
}

/** Opciones de un enum de clasificación según su catálogo de sistema (orden, etiquetas, activos). */
export async function systemOptions(catalogKey: string, fallback: Record<string, string>): Promise<{ value: string; label: string }[]> {
  const rows = await customOptions(catalogKey);
  const valid = rows.filter((r) => r.value in fallback);
  return valid.length ? valid.map(({ value, label }) => ({ value, label })) : Object.entries(fallback).map(([value, label]) => ({ value, label }));
}
