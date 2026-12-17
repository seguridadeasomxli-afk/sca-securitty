import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { notifyLive } from "@/lib/realtime/notify";
import { MODULE_BY_KEY, lineage } from "./registry";
import { parseHm, settingKey, type ConfigLevel, type ModuleSettingInput } from "./resolve";
import { publishConfigVersion, versionToken } from "./service";

/**
 * Escritura de la configuración de módulos (núcleo sin autorización: las Server Actions validan
 * permiso, alcance y reautenticación antes de llamar aquí). Cada cambio, en UNA transacción:
 * fila de configuración + historial inmutable (`config_changes`) + bitácora encadenada
 * (`writeAudit`) + versión global (caché) + aviso en tiempo real (SSE, D-056).
 */

const hm = z.string().refine((v) => parseHm(v) !== null, "Hora inválida (HH:MM)");
export const scheduleSchema = z
  .array(
    z.object({
      days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
      from: hm,
      to: hm,
    }),
  )
  .max(14);

export const reasonSchema = z.string().trim().min(5, "Escribe el motivo del cambio (mínimo 5 caracteres).").max(500);

const id = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);

export const moduleChangeSchema = z
  .object({
    moduleKey: z.string().max(80).refine((k) => MODULE_BY_KEY.has(k), "Módulo o acción desconocido"),
    level: z.enum(["PLATFORM", "ORGANIZATION", "SITE", "CHECKPOINT", "ROLE", "USER"]),
    targetId: z.union([z.literal(""), id]),
    /** null = volver a Heredado */
    state: z.enum(["ACTIVE", "INACTIVE"]).nullable(),
    validFrom: z.coerce.date().nullable().optional(),
    validUntil: z.coerce.date().nullable().optional(),
    schedule: scheduleSchema.nullable().optional(),
    allowCloseOpen: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if ((v.level === "PLATFORM") !== (v.targetId === "")) ctx.addIssue({ code: "custom", path: ["targetId"], message: "Objetivo inválido para el nivel" });
    const def = MODULE_BY_KEY.get(v.moduleKey);
    if (def && (def.mandatory || lineage(v.moduleKey).some((d) => d.mandatory && d.parentKey === null))) {
      ctx.addIssue({ code: "custom", path: ["moduleKey"], message: "Es obligatorio del sistema: no se configura." });
    }
    if (def && def.scope === "site" && v.level === "CHECKPOINT") ctx.addIssue({ code: "custom", path: ["level"], message: "Este módulo se configura por sitio, no por caseta." });
    if (v.validFrom && v.validUntil && v.validUntil <= v.validFrom) ctx.addIssue({ code: "custom", path: ["validUntil"], message: "El fin debe ser posterior al inicio." });
    if (v.level === "ROLE" && v.state === "ACTIVE") ctx.addIssue({ code: "custom", path: ["state"], message: "El nivel rol solo restringe (Inactivo o Heredado)." });
  });
export type ModuleChange = z.infer<typeof moduleChangeSchema>;

export interface ChangeMeta {
  userId: string | null;
  reason: string;
  /** SET | CLEAR | REVERT | TEMPLATE | COPY | APPROVED_REQUEST */
  action?: string;
  requestId?: string | null;
}

/** Sitio al que pertenece el objetivo (RLS y alcance del responsable de seguridad). */
export async function siteOfTarget(level: ConfigLevel, targetId: string, tx: Tx | typeof prisma = prisma): Promise<string | null> {
  if (level === "SITE") return (await tx.site.findFirst({ where: { id: targetId }, select: { id: true } }))?.id ?? null;
  if (level === "CHECKPOINT") return (await tx.checkpoint.findFirst({ where: { id: targetId }, select: { siteId: true } }))?.siteId ?? null;
  return null;
}

async function targetExists(level: ConfigLevel, targetId: string, tx: Tx): Promise<boolean> {
  switch (level) {
    case "PLATFORM":
      return targetId === "";
    case "ORGANIZATION":
      return !!(await tx.organization.findUnique({ where: { id: targetId }, select: { id: true } }));
    case "SITE":
      return !!(await tx.site.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } }));
    case "CHECKPOINT":
      return !!(await tx.checkpoint.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } }));
    case "ROLE":
      return !!(await tx.role.findUnique({ where: { id: targetId }, select: { id: true } }));
    case "USER":
      return !!(await tx.user.findFirst({ where: { id: targetId, deletedAt: null }, select: { id: true } }));
  }
}

type Snapshot = Omit<ModuleSettingInput, "validFrom" | "validUntil" | "since"> & { validFrom: string | null; validUntil: string | null; since: string };

function snapshot(s: { moduleKey: string; level: ConfigLevel; targetId: string; state: "ACTIVE" | "INACTIVE"; validFrom: Date | null; validUntil: Date | null; schedule: unknown; allowCloseOpen: boolean; reason: string; updatedAt: Date }): Snapshot {
  return {
    moduleKey: s.moduleKey,
    level: s.level,
    targetId: s.targetId,
    state: s.state,
    validFrom: s.validFrom?.toISOString() ?? null,
    validUntil: s.validUntil?.toISOString() ?? null,
    schedule: Array.isArray(s.schedule) ? (s.schedule as ModuleSettingInput["schedule"]) : null,
    allowCloseOpen: s.allowCloseOpen,
    since: s.updatedAt.toISOString(),
    reason: s.reason,
  };
}

const json = (v: unknown) => (v === null || v === undefined ? Prisma.JsonNull : (v as Prisma.InputJsonValue));

/** Incrementa la versión global dentro de la transacción. */
export async function bumpConfigVersion(tx: Tx): Promise<{ version: number; token: string }> {
  const rows = await tx.$queryRaw<{ version: number; updatedAt: Date }[]>`
    INSERT INTO "config_versions" ("id", "version", "updatedAt") VALUES (1, 1, clock_timestamp())
    ON CONFLICT ("id") DO UPDATE SET "version" = "config_versions"."version" + 1, "updatedAt" = clock_timestamp()
    RETURNING "version", "updatedAt"`;
  const { version, updatedAt } = rows[0]!;
  return { version, token: versionToken(version, updatedAt) };
}

/**
 * Aplica una lista de cambios en una sola transacción. Devuelve la versión nueva.
 * Lanza Error con mensaje para el usuario si algo no es válido.
 */
export async function applyModuleChanges(changes: ModuleChange[], meta: ChangeMeta): Promise<{ version: number; changed: number }> {
  const reason = reasonSchema.parse(meta.reason);
  const parsed = changes.map((c) => moduleChangeSchema.parse(c));
  const result = await prisma.$transaction(async (tx) => {
    let changed = 0;
    const sites = new Set<string | null>();
    for (const c of parsed) {
      if (!(await targetExists(c.level, c.targetId, tx))) throw new Error("El objetivo de la configuración no existe.");
      const siteId = await siteOfTarget(c.level, c.targetId, tx);
      const existing = await tx.moduleSetting.findUnique({ where: { moduleKey_level_targetId: { moduleKey: c.moduleKey, level: c.level, targetId: c.targetId } } });
      const before = existing ? snapshot(existing) : null;
      let after: Snapshot | null = null;
      if (c.state === null) {
        if (!existing) continue;
        await tx.moduleSetting.delete({ where: { id: existing.id } });
      } else {
        const data = {
          state: c.state,
          validFrom: c.validFrom ?? null,
          validUntil: c.validUntil ?? null,
          schedule: c.schedule && c.schedule.length ? (c.schedule as Prisma.InputJsonValue) : Prisma.JsonNull,
          allowCloseOpen: c.allowCloseOpen ?? true,
          reason,
          updatedById: meta.userId,
          siteId,
        };
        const same =
          existing &&
          existing.state === data.state &&
          +(existing.validFrom ?? 0) === +(data.validFrom ?? 0) &&
          +(existing.validUntil ?? 0) === +(data.validUntil ?? 0) &&
          JSON.stringify(existing.schedule ?? null) === JSON.stringify(c.schedule && c.schedule.length ? c.schedule : null) &&
          existing.allowCloseOpen === data.allowCloseOpen;
        if (same) continue;
        const row = existing
          ? await tx.moduleSetting.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
          : await tx.moduleSetting.create({ data: { moduleKey: c.moduleKey, level: c.level, targetId: c.targetId, ...data } });
        after = snapshot(row);
      }
      const entityId = settingKey(c.moduleKey, c.level, c.targetId);
      const action = meta.action ?? (c.state === null ? "CLEAR" : "SET");
      await tx.configChange.create({
        data: { userId: meta.userId, entityType: "ModuleSetting", entityId, action, before: json(before), after: json(after), reason, siteId, requestId: meta.requestId ?? null },
      });
      await writeAudit({ userId: meta.userId, action: "CONFIG_CHANGE", entityType: "ModuleSetting", entityId, before, after: { ...(after ?? { state: "INHERITED" }), changeAction: action, reason } }, tx);
      sites.add(siteId);
      changed++;
    }
    if (!changed) return { version: -1, token: "", changed, sites };
    const { version, token } = await bumpConfigVersion(tx);
    // Antes de confirmar (el aviso CONFIG sale al confirmar): otras instancias no releen la marca vieja.
    // Si la transacción falla, la marca huérfana solo provoca una lectura de la BD.
    await publishConfigVersion(token);
    for (const s of sites) await notifyLive(tx, { action: "CONFIG", entityType: "ModuleSetting", entityId: String(version), siteId: s });
    return { version, token, changed, sites };
  });
  if (result.token) await publishConfigVersion(result.token);
  return { version: result.version, changed: result.changed };
}
