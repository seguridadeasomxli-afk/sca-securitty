import { TZDate } from "@date-fns/tz";
import { MODULE_BY_KEY, MODULE_DEFS, lineage, type ModuleDef } from "./registry";

/**
 * Resolución PURA de la configuración efectiva (docs/CONFIGURACION_MODULOS.md §3.3).
 * Sin BD ni reloj: recibe las filas de configuración y el instante. Se prueba con tablas de casos.
 */

export const CONFIG_LEVELS = ["PLATFORM", "ORGANIZATION", "SITE", "CHECKPOINT", "ROLE", "USER"] as const;
export type ConfigLevel = (typeof CONFIG_LEVELS)[number];
export type ModuleState = "ACTIVE" | "INACTIVE";

/** Franja semanal en hora local del sitio. days: 1 = lunes … 7 = domingo. `to <= from` cruza medianoche. */
export interface ScheduleWindow {
  days: number[];
  from: string;
  to: string;
}

export interface ModuleSettingInput {
  moduleKey: string;
  level: ConfigLevel;
  /** "" en PLATFORM; id de organización, sitio, caseta, rol o usuario en los demás. */
  targetId: string;
  state: ModuleState;
  validFrom?: Date | null;
  validUntil?: Date | null;
  schedule?: ScheduleWindow[] | null;
  /** Si es INACTIVO: ¿se pueden cerrar los registros abiertos antes de desactivar? */
  allowCloseOpen: boolean;
  /** Desde cuándo rige este estado (para cerrar registros abiertos antes). */
  since: Date;
  reason?: string | null;
}

export interface ResolveContext {
  organizationId: string;
  siteId: string;
  checkpointId?: string | null;
  roleId?: string | null;
  userId?: string | null;
  /** Zona IANA del sitio para horarios. */
  timeZone: string;
  at: Date;
  /** Permisos del usuario; null/undefined = no evaluar permisos (vista del administrador). */
  permissions?: ReadonlySet<string> | null;
}

export type BlockCode =
  | "inactive"
  | "outside_validity"
  | "outside_schedule"
  | "not_enabled"
  | "role"
  | "user"
  | "dependency"
  | "permission";

export interface BlockCause {
  code: BlockCode;
  moduleKey: string;
  level?: ConfigLevel;
  targetId?: string;
  dependency?: string;
  since?: Date;
  allowCloseOpen: boolean;
  reason?: string | null;
}

export interface ActionResolution {
  key: string;
  enabled: boolean;
  causes: BlockCause[];
  /** Nivel que define el valor efectivo (indicador de la matriz). "DEFAULT" = registro. */
  origin: ConfigLevel | "DEFAULT";
}

const LOCATION_LEVELS: readonly ConfigLevel[] = ["PLATFORM", "ORGANIZATION", "SITE", "CHECKPOINT"];

export function settingKey(moduleKey: string, level: ConfigLevel, targetId: string): string {
  return `${moduleKey}|${level}|${targetId}`;
}

export function indexSettings(settings: readonly ModuleSettingInput[]): Map<string, ModuleSettingInput> {
  return new Map(settings.map((s) => [settingKey(s.moduleKey, s.level, s.targetId), s]));
}

function targetFor(level: ConfigLevel, ctx: ResolveContext): string | null {
  switch (level) {
    case "PLATFORM":
      return "";
    case "ORGANIZATION":
      return ctx.organizationId;
    case "SITE":
      return ctx.siteId;
    case "CHECKPOINT":
      return ctx.checkpointId ?? null;
    case "ROLE":
      return ctx.roleId ?? null;
    case "USER":
      return ctx.userId ?? null;
  }
}

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseHm(v: string): number | null {
  const m = HM.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** ¿El instante cae en alguna franja? (hora local del sitio) */
export function inSchedule(windows: readonly ScheduleWindow[], at: Date, timeZone: string): boolean {
  const local = new TZDate(at.getTime(), timeZone);
  const day = ((local.getDay() + 6) % 7) + 1; // 1 = lunes … 7 = domingo
  const prev = day === 1 ? 7 : day - 1;
  const minute = local.getHours() * 60 + local.getMinutes();
  return windows.some((w) => {
    const from = parseHm(w.from);
    const to = parseHm(w.to);
    if (from === null || to === null) return false;
    if (from === to) return w.days.includes(day); // día completo
    if (from < to) return w.days.includes(day) && minute >= from && minute < to;
    // Cruza medianoche: la franja empieza el día listado y termina al día siguiente
    return (w.days.includes(day) && minute >= from) || (w.days.includes(prev) && minute < to);
  });
}

type Window = "inside" | "before_or_after" | "off_schedule";

function windowState(s: ModuleSettingInput, ctx: ResolveContext): Window {
  if ((s.validFrom && ctx.at < s.validFrom) || (s.validUntil && ctx.at >= s.validUntil)) return "before_or_after";
  if (s.schedule && s.schedule.length > 0 && !inSchedule(s.schedule, ctx.at, ctx.timeZone)) return "off_schedule";
  return "inside";
}

/**
 * Configuración efectiva de una acción (o módulo) en el contexto.
 *
 * 1. Cadena de lugar (plataforma → organización → sitio → caseta) sobre la acción y su módulo:
 *    INACTIVO vigente es un techo; ACTIVO con vigencia/horario fuera de su franja apaga.
 * 2. Encendida = activa por omisión o algún nivel la puso ACTIVA.
 * 3. Rol INACTIVO restringe; 4. Usuario INACTIVO restringe y ACTIVO solo anula una restricción de rol.
 * 5. Dependencias apagadas apagan. 6. Permisos (si se pasan).
 * Lo obligatorio no se configura por sí mismo (solo cae si cae su módulo, salvo módulos obligatorios).
 */
export function resolveAction(
  key: string,
  index: ReadonlyMap<string, ModuleSettingInput>,
  ctx: ResolveContext,
  _visiting: Set<string> = new Set(),
): ActionResolution {
  const def = MODULE_BY_KEY.get(key);
  if (!def) return { key, enabled: false, causes: [{ code: "not_enabled", moduleKey: key, allowCloseOpen: false }], origin: "DEFAULT" };

  const chain = lineage(key); // [acción, módulo]
  const causes: BlockCause[] = [];
  let deepestActive: ConfigLevel | null = null;
  const rootMandatory = chain[chain.length - 1]?.mandatory ?? false;

  for (const d of chain) {
    // Un módulo obligatorio no se apaga; una acción obligatoria solo cae con su módulo.
    if (rootMandatory || d.mandatory) {
      if (!d.defaultEnabled) causes.push({ code: "not_enabled", moduleKey: d.key, allowCloseOpen: false });
      continue;
    }
    let explicitOn = false;
    for (const level of LOCATION_LEVELS) {
      const target = targetFor(level, ctx);
      if (target === null) continue;
      const s = index.get(settingKey(d.key, level, target));
      if (!s) continue;
      const w = windowState(s, ctx);
      if (s.state === "INACTIVE") {
        if (w === "inside") {
          causes.push({ code: "inactive", moduleKey: d.key, level, targetId: target, since: s.since, allowCloseOpen: s.allowCloseOpen, reason: s.reason });
        }
      } else {
        if (w === "inside") {
          explicitOn = true;
          if (!deepestActive || LOCATION_LEVELS.indexOf(level) > LOCATION_LEVELS.indexOf(deepestActive)) deepestActive = level;
        } else {
          causes.push({
            code: w === "off_schedule" ? "outside_schedule" : "outside_validity",
            moduleKey: d.key,
            level,
            targetId: target,
            since: s.since,
            allowCloseOpen: true,
            reason: s.reason,
          });
        }
      }
    }
    if (!d.defaultEnabled && !explicitOn) causes.push({ code: "not_enabled", moduleKey: d.key, allowCloseOpen: false });
  }

  // Rol y usuario (solo restringen; el usuario puede anular una restricción de su rol)
  if (!rootMandatory) {
    for (const d of chain) {
      if (d.mandatory) continue;
      const role = ctx.roleId ? index.get(settingKey(d.key, "ROLE", ctx.roleId)) : undefined;
      const user = ctx.userId ? index.get(settingKey(d.key, "USER", ctx.userId)) : undefined;
      const roleBlocks = role && role.state === "INACTIVE" && windowState(role, ctx) === "inside";
      const userOn = user && user.state === "ACTIVE" && windowState(user, ctx) === "inside";
      const userBlocks = user && user.state === "INACTIVE" && windowState(user, ctx) === "inside";
      if (userBlocks) causes.push({ code: "user", moduleKey: d.key, level: "USER", targetId: ctx.userId!, since: user.since, allowCloseOpen: false, reason: user.reason });
      else if (roleBlocks && !userOn) causes.push({ code: "role", moduleKey: d.key, level: "ROLE", targetId: ctx.roleId!, since: role.since, allowCloseOpen: false, reason: role.reason });
    }
  }

  // Dependencias (sin evaluar permisos: es configuración del lugar)
  for (const dep of def.dependsOn) {
    if (_visiting.has(dep)) continue;
    const r = resolveAction(dep, index, { ...ctx, permissions: null }, new Set([..._visiting, key]));
    if (!r.enabled) causes.push({ code: "dependency", moduleKey: key, dependency: dep, allowCloseOpen: false });
  }

  if (ctx.permissions && def.permissions.length > 0 && !def.permissions.some((p) => ctx.permissions!.has(p))) {
    causes.push({ code: "permission", moduleKey: key, allowCloseOpen: false });
  }

  const origin: ConfigLevel | "DEFAULT" = causes.find((c) => c.level)?.level ?? deepestActive ?? "DEFAULT";
  return { key, enabled: causes.length === 0, causes, origin };
}

/** Todas las acciones y módulos del registro en el contexto. */
export function resolveAll(settings: readonly ModuleSettingInput[], ctx: ResolveContext, defs: readonly ModuleDef[] = MODULE_DEFS): Map<string, ActionResolution> {
  const index = indexSettings(settings);
  return new Map(defs.map((d) => [d.key, resolveAction(d.key, index, ctx)]));
}

/**
 * ¿Se puede cerrar un registro abierto en `openedAt` con esta acción aunque esté apagada?
 * Solo acciones de cierre, y solo si toda causa es una desactivación posterior a la apertura
 * que lo permite, o una franja de vigencia/horario (lo que entró dentro de horario puede salir).
 */
export function canCloseOpen(r: ActionResolution, openedAt: Date): boolean {
  if (r.enabled) return true;
  const def = MODULE_BY_KEY.get(r.key);
  if (!def?.closesOpen) return false;
  return r.causes.every((c) => {
    if (!c.allowCloseOpen) return false;
    if (c.code === "outside_schedule" || c.code === "outside_validity") return true;
    if (c.code === "inactive") return !!c.since && c.since.getTime() > openedAt.getTime();
    return false;
  });
}

const LEVEL_LABEL: Record<ConfigLevel, string> = {
  PLATFORM: "la plataforma",
  ORGANIZATION: "la organización",
  SITE: "el sitio",
  CHECKPOINT: "la caseta",
  ROLE: "tu rol",
  USER: "tu usuario",
};

/** Mensaje claro para el 403 y la interfaz. */
export function describeBlock(r: ActionResolution): string {
  const c = r.causes[0];
  if (!c) return "";
  const name = MODULE_BY_KEY.get(c.moduleKey)?.name ?? c.moduleKey;
  switch (c.code) {
    case "inactive":
      return `«${name}» está desactivado en ${LEVEL_LABEL[c.level!]}${c.reason ? ` (${c.reason})` : ""}.`;
    case "outside_schedule":
      return `«${name}» está fuera de su horario en ${LEVEL_LABEL[c.level!]}.`;
    case "outside_validity":
      return `«${name}» no está vigente en ${LEVEL_LABEL[c.level!]}.`;
    case "not_enabled":
      return `«${name}» no está habilitado.`;
    case "role":
    case "user":
      return `«${name}» está restringido para ${LEVEL_LABEL[c.level!]}.`;
    case "dependency":
      return `«${name}» requiere «${MODULE_BY_KEY.get(c.dependency!)?.name ?? c.dependency}», que está desactivado.`;
    case "permission":
      return "No tienes permiso para esta acción.";
  }
}
