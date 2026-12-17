import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { writeAudit } from "@/lib/audit";
import { notifyLive } from "@/lib/realtime/notify";
import { reasonSchema, siteOfTarget } from "@/lib/modules/write";
import { VALUE_CATALOGS, isValueCatalog, type ValueCatalogKey } from "./values";

/**
 * Disponibilidad de valores por sitio o caseta (C5). Quien tiene `config.manage` la cambia en sus
 * sitios; cada cambio deja historial (config_changes), bitácora y aviso CONFIG a las casetas.
 */
export const restrictionInput = z.object({
  catalogKey: z.string().refine(isValueCatalog, "Catálogo sin disponibilidad por caseta."),
  level: z.enum(["SITE", "CHECKPOINT"]),
  targetId: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/),
  /** null = sin restricción (todos los valores de su alcance) */
  allowedIds: z.array(z.string().max(40)).max(500).nullable(),
  reason: reasonSchema,
});
export type RestrictionInput = z.infer<typeof restrictionInput>;

type Finder = { findMany(args: object): Promise<{ id: string; siteId: string | null }[]> };

export async function saveRestriction(user: CurrentUser, raw: unknown): Promise<{ changed: boolean }> {
  if (!user.permissions.has("config.manage")) throw new ForbiddenError();
  const p = restrictionInput.parse(raw);
  const catalogKey = p.catalogKey as ValueCatalogKey;
  const siteId = await siteOfTarget(p.level, p.targetId);
  if (!siteId) throw new ForbiddenError("El objetivo no existe.");
  if (user.siteIds && !user.siteIds.includes(siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
  let allowed: string[] | null = null;
  if (p.allowedIds) {
    const ids = [...new Set(p.allowedIds)];
    const d = (prisma as unknown as Record<string, Finder>)[VALUE_CATALOGS[catalogKey]]!;
    const rows = await d.findMany({ where: { id: { in: ids } }, select: { id: true, siteId: true } });
    if (rows.length !== ids.length || rows.some((r) => r.siteId && r.siteId !== siteId)) throw new ForbiddenError("Hay valores que no pertenecen a este catálogo o sitio.");
    if (ids.length === 0) throw new ForbiddenError("Deja al menos un valor disponible (o quita la restricción).");
    allowed = ids.sort();
  }
  return prisma.$transaction(async (tx) => {
    const before = await tx.catalogRestriction.findUnique({ where: { catalogKey_level_targetId: { catalogKey, level: p.level, targetId: p.targetId } } });
    const same = (before?.allowedIds.slice().sort().join(",") ?? null) === (allowed?.join(",") ?? null);
    if (same) return { changed: false };
    if (allowed) {
      await tx.catalogRestriction.upsert({
        where: { catalogKey_level_targetId: { catalogKey, level: p.level, targetId: p.targetId } },
        create: { catalogKey, level: p.level, targetId: p.targetId, siteId, allowedIds: allowed, reason: p.reason, updatedById: user.id },
        update: { allowedIds: allowed, reason: p.reason, updatedById: user.id },
      });
    } else if (before) await tx.catalogRestriction.delete({ where: { id: before.id } });
    const entityId = `${catalogKey}|${p.level}|${p.targetId}`;
    await tx.configChange.create({
      data: { userId: user.id, entityType: "CatalogRestriction", entityId, action: allowed ? "SET" : "CLEAR", before: before ? { allowedIds: before.allowedIds } : undefined, after: allowed ? { allowedIds: allowed } : undefined, reason: p.reason, siteId },
    });
    await writeAudit({ userId: user.id, action: "CONFIG_CHANGE", entityType: "CatalogRestriction", entityId, before: before ? { allowedIds: before.allowedIds } : null, after: { allowedIds: allowed, reason: p.reason } }, tx);
    await notifyLive(tx, { action: "CONFIG", entityType: "CatalogRestriction", entityId, siteId });
    return { changed: true };
  });
}

/** Restricciones vigentes de un catálogo en los sitios del usuario. */
export async function restrictionsOf(user: CurrentUser, catalogKey: ValueCatalogKey) {
  return prisma.catalogRestriction.findMany({ where: { catalogKey, ...(user.siteIds ? { siteId: { in: user.siteIds } } : {}) } });
}
