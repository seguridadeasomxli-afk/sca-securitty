import "server-only";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { writeAudit } from "@/lib/audit";
import { getSettings } from "@/lib/settings";
import { MODULE_BY_KEY, MODULE_DEFS, type ModuleDef } from "./registry";
import { resolveAll, type ActionResolution, type ConfigLevel, type ModuleSettingInput } from "./resolve";
import { currentSettings, deserializeSetting } from "./service";
import { applyModuleChanges, moduleChangeSchema, reasonSchema, siteOfTarget, type ModuleChange } from "./write";

/**
 * Administración de la configuración de módulos (C4): alcance por usuario, matriz por objetivo,
 * vista previa e impacto, plantillas, copia entre casetas/sitios, historial con reversión y
 * doble aprobación opcional. La autorización vive aquí; `write.ts` es el núcleo sin permisos.
 */

export const LEVEL_NAME: Record<ConfigLevel, string> = {
  PLATFORM: "Plataforma",
  ORGANIZATION: "Organización",
  SITE: "Sitio",
  CHECKPOINT: "Caseta",
  ROLE: "Rol",
  USER: "Usuario",
};

/** Niveles que solo administra quien tiene alcance de toda la organización. */
const ORG_LEVELS: ReadonlySet<ConfigLevel> = new Set(["PLATFORM", "ORGANIZATION", "ROLE", "USER"]);

export const orgWide = (user: CurrentUser) => user.siteIds === null;

export interface ConfigTargetOption {
  level: ConfigLevel;
  id: string;
  label: string;
  siteId: string | null;
}

/** Objetivos que el usuario puede consultar (y, con config.manage, cambiar). */
export async function configTargets(user: CurrentUser): Promise<ConfigTargetOption[]> {
  const siteWhere = user.siteIds ? { id: { in: user.siteIds } } : {};
  const [orgs, sites, cps, roles, users] = await Promise.all([
    orgWide(user) ? prisma.organization.findMany({ select: { id: true, name: true } }) : [],
    prisma.site.findMany({ where: { deletedAt: null, ...siteWhere }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.checkpoint.findMany({
      where: { deletedAt: null, site: { deletedAt: null, ...siteWhere } },
      select: { id: true, name: true, siteId: true, site: { select: { code: true } } },
      orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
    }),
    orgWide(user) ? prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    orgWide(user) ? prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true, username: true }, orderBy: { name: "asc" }, take: 500 }) : [],
  ]);
  return [
    ...(orgWide(user) ? [{ level: "PLATFORM" as const, id: "", label: "Plataforma (todas las organizaciones)", siteId: null }] : []),
    ...orgs.map((o) => ({ level: "ORGANIZATION" as const, id: o.id, label: o.name, siteId: null })),
    ...sites.map((s) => ({ level: "SITE" as const, id: s.id, label: `${s.name} (${s.code})`, siteId: s.id })),
    ...cps.map((c) => ({ level: "CHECKPOINT" as const, id: c.id, label: `${c.site.code} · ${c.name}`, siteId: c.siteId })),
    ...roles.map((r) => ({ level: "ROLE" as const, id: r.id, label: r.name, siteId: null })),
    ...users.map((u) => ({ level: "USER" as const, id: u.id, label: `${u.name} (${u.username})`, siteId: null })),
  ];
}

/** Lanza ForbiddenError si el usuario no puede cambiar ese objetivo. */
export async function assertCanManage(user: CurrentUser, level: ConfigLevel, targetId: string): Promise<void> {
  if (!user.permissions.has("config.manage")) throw new ForbiddenError();
  if (ORG_LEVELS.has(level)) {
    if (!orgWide(user)) throw new ForbiddenError("Ese nivel solo lo configura un usuario con alcance de toda la organización.");
    return;
  }
  const siteId = await siteOfTarget(level, targetId);
  if (!siteId) throw new ForbiddenError("El objetivo no existe.");
  if (user.siteIds && !user.siteIds.includes(siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
}

export async function assertCanView(user: CurrentUser, level: ConfigLevel, targetId: string): Promise<void> {
  if (!user.permissions.has("config.view") && !user.permissions.has("config.manage")) throw new ForbiddenError();
  if (ORG_LEVELS.has(level)) {
    if (!orgWide(user)) throw new ForbiddenError("Ese nivel solo lo consulta un usuario con alcance de toda la organización.");
    return;
  }
  const siteId = await siteOfTarget(level, targetId);
  if (!siteId || (user.siteIds && !user.siteIds.includes(siteId))) throw new ForbiddenError("No tienes acceso a ese sitio.");
}

/** Lugar con el que se calcula la vista previa (efectivo) de un objetivo. */
async function previewContext(level: ConfigLevel, targetId: string, previewSiteId?: string | null) {
  let siteId: string | null = null;
  let checkpointId: string | null = null;
  if (level === "CHECKPOINT") {
    const cp = await prisma.checkpoint.findFirst({ where: { id: targetId }, select: { siteId: true } });
    siteId = cp?.siteId ?? null;
    checkpointId = targetId;
  } else if (level === "SITE") siteId = targetId;
  else siteId = previewSiteId ?? null;
  const site = siteId
    ? await prisma.site.findFirst({ where: { id: siteId }, select: { id: true, organizationId: true, timezone: true } })
    : await prisma.site.findFirst({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, organizationId: true, timezone: true } });
  if (!site) return null;
  return {
    organizationId: site.organizationId,
    siteId: site.id,
    checkpointId,
    roleId: level === "ROLE" ? targetId : null,
    userId: level === "USER" ? targetId : null,
    timeZone: site.timezone,
  };
}

export interface MatrixRow {
  def: ModuleDef;
  /** Valor propio en este nivel/objetivo (null = Heredado). */
  own: ModuleSettingInput | null;
  /** Lo que aplica con todos los niveles (vista previa). */
  effective: ActionResolution | null;
  /** Se puede configurar en este nivel. */
  editable: boolean;
  note: string | null;
}

export function editableAt(def: ModuleDef, level: ConfigLevel): { editable: boolean; note: string | null } {
  if (def.mandatory || (def.parentKey && MODULE_BY_KEY.get(def.parentKey)?.mandatory)) return { editable: false, note: "Obligatorio del sistema" };
  if (def.scope === "site" && level === "CHECKPOINT") return { editable: false, note: "Se configura por sitio" };
  return { editable: true, note: null };
}

/** Matriz de un objetivo: valor propio, efectivo y origen por cada módulo y acción. */
export async function moduleMatrix(level: ConfigLevel, targetId: string, opts: { previewSiteId?: string | null; overrides?: ModuleChange[] } = {}): Promise<MatrixRow[]> {
  let settings = await currentSettings();
  // Vista previa: aplica los cambios propuestos sin guardarlos
  if (opts.overrides?.length) {
    const map = new Map(settings.map((s) => [`${s.moduleKey}|${s.level}|${s.targetId}`, s]));
    for (const c of opts.overrides) {
      const k = `${c.moduleKey}|${c.level}|${c.targetId}`;
      if (c.state === null) map.delete(k);
      else
        map.set(k, {
          moduleKey: c.moduleKey,
          level: c.level,
          targetId: c.targetId,
          state: c.state,
          validFrom: c.validFrom ?? null,
          validUntil: c.validUntil ?? null,
          schedule: c.schedule ?? null,
          allowCloseOpen: c.allowCloseOpen ?? true,
          since: new Date(),
          reason: "Vista previa",
        });
    }
    settings = [...map.values()];
  }
  const ctx = await previewContext(level, targetId, opts.previewSiteId);
  const eff = ctx ? resolveAll(settings, { ...ctx, at: new Date() }) : null;
  const own = new Map(settings.filter((s) => s.level === level && s.targetId === targetId).map((s) => [s.moduleKey, s]));
  return MODULE_DEFS.map((def) => ({ def, own: own.get(def.key) ?? null, effective: eff?.get(def.key) ?? null, ...editableAt(def, level) }));
}

export interface Impact {
  turnsOff: { key: string; name: string }[];
  checkpoints: number;
  openRecords: number;
  warnings: string[];
}

/** Advertencias antes de guardar: qué se apaga (incluidas dependencias), casetas y registros abiertos. */
export async function changeImpact(level: ConfigLevel, targetId: string, changes: ModuleChange[], previewSiteId?: string | null): Promise<Impact> {
  const before = await moduleMatrix(level, targetId, { previewSiteId });
  const after = await moduleMatrix(level, targetId, { previewSiteId, overrides: changes });
  const was = new Map(before.map((r) => [r.def.key, r.effective?.enabled]));
  const turnsOff = after.filter((r) => was.get(r.def.key) && r.effective && !r.effective.enabled).map((r) => ({ key: r.def.key, name: r.def.name }));
  let siteIds: string[] = [];
  let checkpoints = 0;
  if (level === "CHECKPOINT") {
    const cp = await prisma.checkpoint.findFirst({ where: { id: targetId }, select: { siteId: true } });
    siteIds = cp ? [cp.siteId] : [];
    checkpoints = 1;
  } else if (level === "SITE") {
    siteIds = [targetId];
    checkpoints = await prisma.checkpoint.count({ where: { siteId: targetId, deletedAt: null, active: true } });
  } else {
    const sites = await prisma.site.findMany({ where: { deletedAt: null }, select: { id: true } });
    siteIds = sites.map((s) => s.id);
    checkpoints = await prisma.checkpoint.count({ where: { deletedAt: null, active: true } });
  }
  const offRoots = new Set(turnsOff.map((t) => t.key.split(".")[0]));
  const openRecords =
    turnsOff.length === 0
      ? 0
      : (offRoots.has("pedestrian") || offRoots.has("badges") ? await prisma.accessRecord.count({ where: { siteId: { in: siteIds }, status: "OPEN", deletedAt: null } }) : 0) +
        (offRoots.has("light_vehicle") ? await prisma.vehicleAccess.count({ where: { siteId: { in: siteIds }, status: "OPEN", deletedAt: null } }) : 0) +
        (offRoots.has("cargo") ? await prisma.cargoAccess.count({ where: { siteId: { in: siteIds }, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null } }) : 0) +
        (offRoots.has("utility") ? await prisma.utilityTrip.count({ where: { siteId: { in: siteIds }, status: "OPEN", deletedAt: null } }) : 0);
  const warnings: string[] = [];
  if (turnsOff.length) warnings.push(`Se desactivan ${turnsOff.length} acciones en ${checkpoints} caseta(s).`);
  const deps = turnsOff.filter((t) => !changes.some((c) => c.moduleKey === t.key || t.key.startsWith(`${c.moduleKey}.`)));
  if (deps.length) warnings.push(`También se apagan por dependencia: ${deps.map((d) => d.name).join(", ")}.`);
  if (openRecords) warnings.push(`Hay ${openRecords} registro(s) abiertos: sus salidas se podrán cerrar (lo abierto antes del cambio).`);
  return { turnsOff, checkpoints, openRecords, warnings };
}

/** ¿El lote necesita doble aprobación? Solo desactivaciones, y solo si el ajuste está activo. */
export async function needsApproval(changes: ModuleChange[]): Promise<boolean> {
  const s = await getSettings();
  return (s["config.dualApproval"] as string) === "si" && changes.some((c) => c.state === "INACTIVE");
}

export type SaveOutcome = { applied: true; changed: number } | { applied: false; requestId: string };

/** Guarda cambios de un objetivo (o crea la solicitud de aprobación). El llamador ya reautenticó. */
export async function saveModuleChanges(user: CurrentUser, changes: ModuleChange[], reason: string, action = "SET"): Promise<SaveOutcome> {
  const parsedReason = reasonSchema.parse(reason);
  const parsed = changes.map((c) => moduleChangeSchema.parse(c));
  for (const c of parsed) await assertCanManage(user, c.level, c.targetId);
  if (await needsApproval(parsed)) {
    const siteId = parsed.length ? await siteOfTarget(parsed[0]!.level, parsed[0]!.targetId) : null;
    const summary = parsed.map((c) => `${MODULE_BY_KEY.get(c.moduleKey)?.name ?? c.moduleKey} → ${c.state === null ? "Heredado" : c.state === "ACTIVE" ? "Activo" : "Inactivo"} (${LEVEL_NAME[c.level]})`).join("; ");
    const req = await prisma.$transaction(async (tx) => {
      const r = await tx.configChangeRequest.create({
        data: { change: JSON.parse(JSON.stringify({ changes: parsed, action })), summary: summary.slice(0, 1000), reason: parsedReason, siteId, requestedById: user.id },
      });
      await writeAudit({ userId: user.id, action: "CONFIG_CHANGE", entityType: "ConfigChangeRequest", entityId: r.id, after: { status: "PENDING", summary, reason: parsedReason } }, tx);
      return r;
    });
    return { applied: false, requestId: req.id };
  }
  const r = await applyModuleChanges(parsed, { userId: user.id, reason: parsedReason, action });
  return { applied: true, changed: r.changed };
}

/** Aprueba (aplica) o rechaza una solicitud. Quien aprueba no puede ser quien la pidió. */
export async function reviewRequest(user: CurrentUser, requestId: string, approve: boolean, note: string | null): Promise<void> {
  if (!user.permissions.has("config.approve")) throw new ForbiddenError();
  const req = await prisma.configChangeRequest.findFirst({ where: { id: requestId, status: "PENDING" } });
  if (!req) throw new ForbiddenError("La solicitud no existe o ya fue revisada.");
  if (req.requestedById === user.id) throw new ForbiddenError("No puedes aprobar tu propia solicitud (doble control).");
  if (req.siteId && user.siteIds && !user.siteIds.includes(req.siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
  const payload = req.change as { changes: ModuleChange[]; action?: string };
  if (approve) {
    for (const c of payload.changes) await assertCanManage({ ...user, permissions: new Set([...user.permissions, "config.manage"]) } as CurrentUser, c.level, c.targetId);
    await applyModuleChanges(payload.changes, { userId: user.id, reason: `${req.reason} · aprobado por ${user.name}`, action: "APPROVED_REQUEST", requestId: req.id });
  }
  // Solo PENDING cambia (dos aprobadores al mismo tiempo: el segundo no hace nada)
  await prisma.$transaction(async (tx) => {
    const upd = await tx.configChangeRequest.updateMany({
      where: { id: req.id, status: "PENDING" },
      data: { status: approve ? "APPLIED" : "REJECTED", reviewedById: user.id, reviewedAt: new Date(), reviewNote: note },
    });
    if (upd.count) await writeAudit({ userId: user.id, action: "CONFIG_CHANGE", entityType: "ConfigChangeRequest", entityId: req.id, before: { status: "PENDING" }, after: { status: approve ? "APPLIED" : "REJECTED", note } }, tx);
  });
}

/** Cambios para dejar un objetivo como una plantilla (los módulos de la plantilla; el resto, sin tocar). */
export async function templateChanges(templateId: string, level: "SITE" | "CHECKPOINT", targetId: string): Promise<ModuleChange[]> {
  const t = await prisma.configTemplate.findFirst({ where: { id: templateId, active: true }, include: { items: true } });
  if (!t) throw new ForbiddenError("La plantilla no existe.");
  const out: ModuleChange[] = [];
  for (const i of t.items) {
    const def = MODULE_BY_KEY.get(i.moduleKey);
    if (!def || !editableAt(def, level).editable) continue;
    out.push({ moduleKey: i.moduleKey, level, targetId, state: i.state, schedule: Array.isArray(i.schedule) ? (i.schedule as ModuleChange["schedule"]) : null });
  }
  return out;
}

/** Cambios para copiar la configuración propia de otra caseta o sitio (misma clase de objetivo). */
export async function copyChanges(level: "SITE" | "CHECKPOINT", sourceId: string, targetId: string): Promise<ModuleChange[]> {
  if (sourceId === targetId) return [];
  const settings = await currentSettings();
  const src = settings.filter((s) => s.level === level && s.targetId === sourceId);
  const dst = settings.filter((s) => s.level === level && s.targetId === targetId);
  const out: ModuleChange[] = src.map((s) => ({
    moduleKey: s.moduleKey,
    level,
    targetId,
    state: s.state,
    validFrom: s.validFrom,
    validUntil: s.validUntil,
    schedule: s.schedule,
    allowCloseOpen: s.allowCloseOpen,
  }));
  for (const d of dst) if (!src.some((s) => s.moduleKey === d.moduleKey)) out.push({ moduleKey: d.moduleKey, level, targetId, state: null });
  return out;
}

export interface HistoryRow {
  id: string;
  at: Date;
  user: string;
  action: string;
  moduleKey: string;
  moduleName: string;
  level: ConfigLevel;
  targetId: string;
  before: string;
  after: string;
  reason: string;
  revertible: boolean;
}

const stateText = (s: { state?: string } | null) => (!s ? "Heredado" : s.state === "ACTIVE" ? "Activo" : "Inactivo");

/** Historial de cambios (inmutable), filtrable por objetivo y módulo, dentro del alcance del usuario. */
export async function configHistory(user: CurrentUser, f: { level?: ConfigLevel; targetId?: string; module?: string; take?: number } = {}): Promise<HistoryRow[]> {
  const where: Record<string, unknown> = { entityType: "ModuleSetting" };
  if (user.siteIds) where.siteId = { in: user.siteIds };
  if (f.level && f.targetId !== undefined) where.entityId = { endsWith: `|${f.level}|${f.targetId}` };
  if (f.module) where.entityId = { ...(where.entityId as object), startsWith: f.module };
  const rows = await prisma.configChange.findMany({ where, orderBy: { at: "desc" }, take: Math.min(f.take ?? 100, 500), include: { user: { select: { name: true } } } });
  return rows.map((r) => {
    const [moduleKey = "", level = "SITE", targetId = ""] = r.entityId.split("|");
    const before = r.before as { state?: string } | null;
    const after = r.after as { state?: string } | null;
    return {
      id: r.id,
      at: r.at,
      user: r.user?.name ?? "Sistema",
      action: r.action,
      moduleKey,
      moduleName: MODULE_BY_KEY.get(moduleKey)?.name ?? moduleKey,
      level: level as ConfigLevel,
      targetId,
      before: stateText(before),
      after: stateText(after),
      reason: r.reason,
      revertible: MODULE_BY_KEY.has(moduleKey),
    };
  });
}

/** Cambio que deja la configuración como estaba antes de un cambio del historial. */
export async function revertChange(changeId: string): Promise<ModuleChange> {
  const r = await prisma.configChange.findFirst({ where: { id: changeId, entityType: "ModuleSetting" } });
  if (!r) throw new ForbiddenError("El cambio no existe.");
  const [moduleKey = "", level = "SITE", targetId = ""] = r.entityId.split("|");
  const before = r.before as Parameters<typeof deserializeSetting>[0] | null;
  if (!before) return { moduleKey, level: level as ConfigLevel, targetId, state: null };
  const s = deserializeSetting(before);
  return { moduleKey, level: level as ConfigLevel, targetId, state: s.state, validFrom: s.validFrom, validUntil: s.validUntil, schedule: s.schedule, allowCloseOpen: s.allowCloseOpen };
}
