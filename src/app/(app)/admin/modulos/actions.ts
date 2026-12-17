"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { failure, type ActionResult } from "../../caseta/action-utils";
import { assertCanManage, assertCanView, changeImpact, copyChanges, moduleMatrix, reviewRequest, revertChange, saveModuleChanges, templateChanges, type Impact } from "@/lib/modules/admin";
import { moduleChangeSchema, reasonSchema, scheduleSchema, type ModuleChange } from "@/lib/modules/write";
import { MODULE_BY_KEY } from "@/lib/modules/registry";
import { toMatrixView, type MatrixView } from "./view";

const level = z.enum(["PLATFORM", "ORGANIZATION", "SITE", "CHECKPOINT", "ROLE", "USER"]);
const id = z.string().max(40).regex(/^[A-Za-z0-9_-]*$/);
const changes = z.array(moduleChangeSchema).max(200);

/** Vista previa: efectivo con los cambios propuestos y advertencias de impacto (no guarda nada). */
export async function previewAction(input: { level: string; targetId: string; previewSiteId?: string | null; changes: unknown }): Promise<ActionResult<{ rows: MatrixView[]; impact: Impact }>> {
  try {
    const user = await requirePermission("config.view");
    const lv = level.parse(input.level);
    const target = id.parse(input.targetId);
    await assertCanView(user, lv, target);
    const list = changes.parse(input.changes);
    for (const c of list) if (c.level !== lv || c.targetId !== target) throw new Error("Cambio fuera del objetivo.");
    const preview = input.previewSiteId ? id.parse(input.previewSiteId) : null;
    const [rows, impact] = await Promise.all([moduleMatrix(lv, target, { previewSiteId: preview, overrides: list }), changeImpact(lv, target, list, preview)]);
    return { ok: true, rows: rows.map(toMatrixView), impact };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    return failure(e);
  }
}

/** Guarda la matriz de un objetivo (reautenticación + motivo obligatorio; doble aprobación si aplica). */
export async function saveMatrixAction(input: { changes: unknown; reason: string }): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    const list = changes.parse(input.changes);
    if (list.length === 0) return { ok: false, error: "No hay cambios que guardar." };
    const r = await saveModuleChanges(user, list, input.reason);
    revalidatePath("/admin/modulos");
    return { ok: true, message: r.applied ? `Configuración guardada (${r.changed} cambio(s)). Las casetas se actualizan en segundos.` : "Solicitud enviada: otra persona con permiso de aprobar debe autorizarla (doble control)." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    if (e instanceof Error && !(e as { digest?: string }).digest && /objetivo|módulo|Heredado|sitio|rol/.test(e.message)) return { ok: false, error: e.message };
    return failure(e);
  }
}

const multi = z.object({ level: z.enum(["SITE", "CHECKPOINT"]), targets: z.array(id).min(1).max(200), reason: reasonSchema });

/** Aplica una plantilla a varias casetas o sitios. */
export async function applyTemplateAction(input: { templateId: string; level: string; targets: string[]; reason: string }): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    const p = multi.parse(input);
    const all: ModuleChange[] = [];
    for (const t of p.targets) all.push(...(await templateChanges(id.parse(input.templateId), p.level, t)));
    if (!all.length) return { ok: false, error: "La plantilla no tiene módulos aplicables a ese nivel." };
    const r = await saveModuleChanges(user, all, p.reason, "TEMPLATE");
    revalidatePath("/admin/modulos");
    return { ok: true, message: r.applied ? `Plantilla aplicada a ${p.targets.length} objetivo(s).` : "Solicitud enviada para aprobación." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    return failure(e);
  }
}

/** Copia la configuración propia de una caseta/sitio a otras del mismo tipo. */
export async function copyConfigAction(input: { level: string; sourceId: string; targets: string[]; reason: string }): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    const p = multi.parse(input);
    const source = id.parse(input.sourceId);
    await assertCanView(user, p.level, source);
    const all: ModuleChange[] = [];
    for (const t of p.targets) all.push(...(await copyChanges(p.level, source, t)));
    if (!all.length) return { ok: false, error: "No hay diferencias que copiar." };
    const r = await saveModuleChanges(user, all, p.reason, "COPY");
    revalidatePath("/admin/modulos");
    return { ok: true, message: r.applied ? `Configuración copiada a ${p.targets.length} objetivo(s) (${r.changed} cambio(s)).` : "Solicitud enviada para aprobación." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    return failure(e);
  }
}

/** Revierte un cambio del historial (deja el valor anterior). */
export async function revertAction(input: { changeId: string; reason: string }): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    const change = await revertChange(id.parse(input.changeId));
    await assertCanManage(user, change.level, change.targetId);
    const r = await saveModuleChanges(user, [change], input.reason, "REVERT");
    revalidatePath("/admin/modulos/historial");
    return { ok: true, message: r.applied ? "Cambio revertido." : "Solicitud de reversión enviada para aprobación." };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    return failure(e);
  }
}

/** Aprueba o rechaza una solicitud de cambio (doble control). */
export async function reviewAction(input: { requestId: string; approve: boolean; note?: string }): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.approve");
    await requireRecentAuth(user);
    await reviewRequest(user, id.parse(input.requestId), !!input.approve, input.note?.trim().slice(0, 500) || null);
    revalidatePath("/admin/modulos/aprobaciones");
    return { ok: true, message: input.approve ? "Solicitud aprobada y aplicada." : "Solicitud rechazada." };
  } catch (e) {
    return failure(e);
  }
}

const templateSchema = z.object({
  id: id.optional(),
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{1,39}$/, "Clave: minúsculas, números y guion bajo (2–40)."),
  name: z.string().trim().min(3).max(100),
  description: z.string().trim().max(500).default(""),
  items: z
    .array(z.object({ moduleKey: z.string().refine((k) => MODULE_BY_KEY.has(k), "Módulo desconocido"), state: z.enum(["ACTIVE", "INACTIVE"]), schedule: scheduleSchema.nullable().optional() }))
    .max(200),
});

/** Crea o edita una plantilla (solo superadministrador: config.build). */
export async function saveTemplateAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    const p = templateSchema.parse(input);
    const saved = await prisma.$transaction(async (tx) => {
      const before = p.id ? await tx.configTemplate.findUnique({ where: { id: p.id }, include: { items: true } }) : null;
      if (before?.system) throw new Error("Las plantillas del sistema no se editan: duplícala.");
      const t = before
        ? await tx.configTemplate.update({ where: { id: before.id }, data: { name: p.name, description: p.description, key: p.key } })
        : await tx.configTemplate.create({ data: { key: p.key, name: p.name, description: p.description } });
      await tx.configTemplateItem.deleteMany({ where: { templateId: t.id } });
      if (p.items.length) await tx.configTemplateItem.createMany({ data: p.items.map((i) => ({ templateId: t.id, moduleKey: i.moduleKey, state: i.state, schedule: i.schedule ?? undefined })) });
      await tx.configChange.create({ data: { userId: user.id, entityType: "ConfigTemplate", entityId: t.key, action: before ? "UPDATE" : "CREATE", before: before ? JSON.parse(JSON.stringify(before)) : undefined, after: JSON.parse(JSON.stringify(p)), reason: before ? "Edición de plantilla" : "Nueva plantilla" } });
      await writeAudit({ userId: user.id, action: before ? "UPDATE" : "CREATE", entityType: "ConfigTemplate", entityId: t.id, after: { key: p.key, items: p.items.length } }, tx);
      return t;
    });
    revalidatePath("/admin/modulos/plantillas");
    return { ok: true, id: saved.id };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    if (e instanceof Error && /plantillas del sistema|Unique constraint/.test(e.message)) return { ok: false, error: /Unique/.test(e.message) ? "Ya existe una plantilla con esa clave." : e.message };
    return failure(e);
  }
}

/** Baja lógica de una plantilla. */
export async function deactivateTemplateAction(templateId: string): Promise<ActionResult<object>> {
  try {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    const t = await prisma.configTemplate.findUnique({ where: { id: id.parse(templateId) } });
    if (!t || t.system) return { ok: false, error: "Las plantillas del sistema no se dan de baja." };
    await prisma.$transaction(async (tx) => {
      await tx.configTemplate.update({ where: { id: t.id }, data: { active: false } });
      await writeAudit({ userId: user.id, action: "DELETE", entityType: "ConfigTemplate", entityId: t.id, before: { active: true }, after: { active: false } }, tx);
    });
    revalidatePath("/admin/modulos/plantillas");
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
