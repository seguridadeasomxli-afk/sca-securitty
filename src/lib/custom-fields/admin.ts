import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { writeAudit } from "@/lib/audit";
import { notifyLive } from "@/lib/realtime/notify";
import { reasonSchema, siteOfTarget } from "@/lib/modules/write";
import { FIELD_TYPES, validationSchema } from "@/lib/custom-catalogs/schema";
import { keyProblem, type CustomFieldEntity } from "./rules";

/**
 * Administración de campos personalizados (C7, D-058).
 * - Definiciones (qué se captura): `config.build` (solo superadministrador).
 * - Vinculaciones (dónde se pide y si es obligatorio): `config.manage` en sus sitios; el nivel
 *   organización solo con alcance de toda la organización.
 * La clave nunca cambia; el tipo y la marca de dato personal no cambian una vez capturados valores.
 * Cada cambio sube la versión, deja historial (config_changes), bitácora y aviso CONFIG a las casetas.
 */
export class CustomFieldAdminError extends Error {}

export const ENTITIES = ["ACCESS_RECORD", "CARGO_ACCESS", "VEHICLE_ACCESS", "UTILITY_TRIP"] as const;
const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as Prisma.InputJsonValue;
const idRe = /^[A-Za-z0-9_-]+$/;

export const definitionInput = z
  .object({
    id: z.string().max(40).regex(idRe).optional(),
    entity: z.enum(ENTITIES),
    key: z.string().trim(),
    label: z.string().trim().min(2, "Etiqueta requerida.").max(80),
    type: z.enum(FIELD_TYPES),
    validation: validationSchema.nullable().optional(),
    listCatalogKey: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).nullable().optional(),
    personalData: z.boolean().default(false),
    appliesTo: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{1,29}$/)).max(10).default([]),
    help: z.string().trim().max(200).default(""),
  })
  .superRefine((d, ctx) => {
    const k = keyProblem(d.entity, d.key);
    if (k) ctx.addIssue({ code: "custom", path: ["key"], message: k });
    if (d.type === "LIST" && !d.listCatalogKey) ctx.addIssue({ code: "custom", path: ["listCatalogKey"], message: "Elige el catálogo de la lista." });
    const v = d.validation;
    if (v?.min !== undefined && v?.max !== undefined && v.min > v.max) ctx.addIssue({ code: "custom", path: ["validation"], message: "El mínimo no puede ser mayor al máximo." });
  });

export const bindingInput = z.object({
  definitionId: z.string().min(1).max(40).regex(idRe),
  level: z.enum(["ORGANIZATION", "SITE", "CHECKPOINT"]),
  targetId: z.string().trim().min(1).max(40).regex(idRe),
  /** INHERIT borra la vinculación de ese nivel */
  state: z.enum(["ACTIVE", "INACTIVE", "INHERIT"]),
  required: z.boolean().default(false),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  reason: reasonSchema,
});

const TABLE: Record<CustomFieldEntity, Prisma.Sql> = {
  ACCESS_RECORD: Prisma.sql`access_records`,
  CARGO_ACCESS: Prisma.sql`cargo_access`,
  VEHICLE_ACCESS: Prisma.sql`vehicle_access`,
  UTILITY_TRIP: Prisma.sql`utility_trips`,
};

/** ¿Hay registros con valor capturado para la clave? (solo existencia de la clave, nunca el valor) */
async function keyUsed(tx: Prisma.TransactionClient, entity: CustomFieldEntity, key: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ used: boolean }[]>`SELECT EXISTS (SELECT 1 FROM ${TABLE[entity]} WHERE "customFields" ? ${key}) AS used`;
  return !!rows[0]?.used;
}

async function change(tx: Prisma.TransactionClient, user: CurrentUser, entityType: string, entityId: string, action: string, before: unknown, after: unknown, reason: string, siteId: string | null) {
  await tx.configChange.create({ data: { userId: user.id, entityType, entityId, action, before: before ? json(before) : undefined, after: after ? json(after) : undefined, reason, siteId } });
  await writeAudit({ userId: user.id, action: "CONFIG_CHANGE", entityType, entityId, before: before ?? null, after: after ?? null }, tx);
  await notifyLive(tx, { action: "CONFIG", entityType, entityId, siteId });
}

export async function listDefinitions(entity: CustomFieldEntity) {
  return prisma.customFieldDefinition.findMany({ where: { entity }, orderBy: [{ active: "desc" }, { label: "asc" }], include: { bindings: true } });
}

export async function saveDefinition(user: CurrentUser, raw: unknown) {
  if (!user.permissions.has("config.build")) throw new ForbiddenError();
  const p = definitionInput.parse(raw);
  return prisma
    .$transaction(async (tx) => {
      const before = p.id ? await tx.customFieldDefinition.findFirst({ where: { id: p.id } }) : null;
      if (p.id && !before) throw new CustomFieldAdminError("El campo no existe.");
      if (before && (before.entity !== p.entity || before.key !== p.key)) throw new CustomFieldAdminError("La clave del campo no cambia una vez creada (crea un campo nuevo).");
      if (p.listCatalogKey && p.type === "LIST" && !(await tx.customCatalog.findUnique({ where: { key: p.listCatalogKey } }))) throw new CustomFieldAdminError("El catálogo de la lista no existe.");
      if (before && (before.type !== p.type || before.personalData !== p.personalData) && (await keyUsed(tx, p.entity, p.key))) {
        throw new CustomFieldAdminError("Con valores capturados, el tipo y la marca de dato personal no cambian (crea un campo nuevo).");
      }
      const data = {
        label: p.label,
        type: p.type,
        validation: p.validation ? json(p.validation) : Prisma.JsonNull,
        listCatalogKey: p.type === "LIST" ? (p.listCatalogKey ?? null) : null,
        personalData: p.personalData,
        appliesTo: p.appliesTo,
        help: p.help,
      };
      const saved = before
        ? await tx.customFieldDefinition.update({ where: { id: before.id }, data: { ...data, version: { increment: 1 }, active: true } })
        : await tx.customFieldDefinition.create({ data: { entity: p.entity, key: p.key, ...data } });
      await change(tx, user, "CustomFieldDefinition", `${p.entity}.${p.key}`, before ? "UPDATE" : "CREATE", before, saved, before ? "Edición de campo personalizado" : "Nuevo campo personalizado", null);
      return saved;
    })
    .catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new CustomFieldAdminError("Ya existe un campo con esa clave en este formulario.");
      throw e;
    });
}

/** Baja lógica: deja de pedirse en todas partes; los valores capturados se conservan y se siguen mostrando. */
export async function deactivateDefinition(user: CurrentUser, definitionId: string) {
  if (!user.permissions.has("config.build")) throw new ForbiddenError();
  if (!idRe.test(definitionId)) throw new CustomFieldAdminError("El campo no existe.");
  await prisma.$transaction(async (tx) => {
    const d = await tx.customFieldDefinition.findFirst({ where: { id: definitionId } });
    if (!d) throw new CustomFieldAdminError("El campo no existe.");
    await tx.customFieldDefinition.update({ where: { id: d.id }, data: { active: false, version: { increment: 1 } } });
    await change(tx, user, "CustomFieldDefinition", `${d.entity}.${d.key}`, "DELETE", { active: true }, { active: false }, "Baja de campo personalizado", null);
  });
}

export async function saveBinding(user: CurrentUser, raw: unknown): Promise<{ changed: boolean }> {
  if (!user.permissions.has("config.manage")) throw new ForbiddenError();
  const p = bindingInput.parse(raw);
  let siteId: string | null = null;
  if (p.level === "ORGANIZATION") {
    if (user.siteIds) throw new ForbiddenError("El nivel organización requiere alcance de toda la organización.");
    if (!(await prisma.organization.findUnique({ where: { id: p.targetId }, select: { id: true } }))) throw new ForbiddenError("El objetivo no existe.");
  } else {
    siteId = await siteOfTarget(p.level, p.targetId);
    if (!siteId) throw new ForbiddenError("El objetivo no existe.");
    if (user.siteIds && !user.siteIds.includes(siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
  }
  return prisma.$transaction(async (tx) => {
    const def = await tx.customFieldDefinition.findFirst({ where: { id: p.definitionId } });
    if (!def) throw new CustomFieldAdminError("El campo no existe.");
    const where = { definitionId_level_targetId: { definitionId: def.id, level: p.level, targetId: p.targetId } } as const;
    const before = await tx.customFieldBinding.findUnique({ where });
    const entityId = `${def.entity}.${def.key}|${p.level}|${p.targetId}`;
    if (p.state === "INHERIT") {
      if (!before) return { changed: false };
      await tx.customFieldBinding.delete({ where: { id: before.id } });
      await change(tx, user, "CustomFieldBinding", entityId, "CLEAR", before, null, p.reason, siteId);
      return { changed: true };
    }
    const data = { state: p.state, required: p.state === "ACTIVE" && p.required, sortOrder: p.sortOrder, updatedById: user.id };
    const saved = before ? await tx.customFieldBinding.update({ where: { id: before.id }, data }) : await tx.customFieldBinding.create({ data: { definitionId: def.id, level: p.level, targetId: p.targetId, siteId, ...data } });
    await change(tx, user, "CustomFieldBinding", entityId, "SET", before, saved, p.reason, siteId);
    return { changed: true };
  });
}
