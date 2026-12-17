import "server-only";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/load-user";
import { log } from "@/lib/log";
import { sharedRedis } from "@/lib/rate-limit";
import { MODULE_DEFS } from "./registry";
import { resolveAll, type ActionResolution, type ModuleSettingInput, type ScheduleWindow, type ConfigLevel } from "./resolve";

/**
 * Lectura de la configuración efectiva con caché por versión global (D-059).
 * Cada cambio incrementa `config_versions.version`; las filas vigentes se guardan por versión en
 * memoria y en Redis. Horario y vigencia se evalúan al momento (función pura), así un cambio de
 * hora nunca requiere invalidar nada. Sin Redis se lee de la BD: nunca falla abierto.
 * La marca de versión es `<version>.<updatedAt ms>`: una BD reiniciada o restaurada (seed,
 * respaldo) no reutiliza entradas viejas de Redis aunque su contador vuelva a empezar, y la
 * marca en Redis caduca en 60 s para releer la BD.
 */

const VERSION_TTL_MS = 1000;
const REDIS_VERSION = "sca:cfg:version";
const REDIS_VERSION_TTL_S = 60;
const redisSettingsKey = (v: string) => `sca:cfg:settings:${v}`;
const TOKEN = /^\d+\.\d+$/;

/** Marca única de una versión: contador + instante del cambio. */
export const versionToken = (version: number, at: Date) => `${version}.${at.getTime()}`;

type CacheState = { version: string; checkedAt: number; settings: Map<string, ModuleSettingInput[]> };
const g = globalThis as unknown as { __scaCfg2?: CacheState };
const cache: CacheState = (g.__scaCfg2 ??= { version: "", checkedAt: 0, settings: new Map() });

async function setRedisVersion(token: string) {
  try {
    const r = await sharedRedis();
    if (r) await r.set(REDIS_VERSION, token, "EX", REDIS_VERSION_TTL_S);
  } catch (err) {
    log.warn("config.redis_version_failed", { err });
  }
}

/** Marca de la versión vigente (Redis → BD), con 1 s de caché en proceso. */
export async function configVersion(force = false): Promise<string> {
  const now = Date.now();
  if (!force && cache.version && now - cache.checkedAt < VERSION_TTL_MS) return cache.version;
  let v: string | null = null;
  try {
    const r = await sharedRedis();
    const raw = r ? await r.get(REDIS_VERSION) : null;
    if (raw !== null && TOKEN.test(raw)) v = raw;
  } catch {
    v = null;
  }
  if (v === null) {
    const row = await prisma.configVersion.findUnique({ where: { id: 1 } });
    v = row ? versionToken(row.version, row.updatedAt) : "0.0";
    await setRedisVersion(v);
  }
  cache.version = v;
  cache.checkedAt = now;
  return v;
}

/** Un aviso CONFIG del canal en vivo: la próxima lectura vuelve a consultar la versión (otra instancia cambió algo). */
export function invalidateConfigVersion(): void {
  cache.checkedAt = 0;
}

/** Tras un cambio local: fija la versión nueva en proceso y en Redis. */
export async function publishConfigVersion(token: string): Promise<void> {
  cache.version = token;
  cache.checkedAt = Date.now();
  await setRedisVersion(token);
}

type Row = {
  moduleKey: string;
  level: ConfigLevel;
  targetId: string;
  state: "ACTIVE" | "INACTIVE";
  validFrom: Date | null;
  validUntil: Date | null;
  schedule: unknown;
  allowCloseOpen: boolean;
  updatedAt: Date;
  reason: string;
};

export function toInput(r: Row): ModuleSettingInput {
  return {
    moduleKey: r.moduleKey,
    level: r.level,
    targetId: r.targetId,
    state: r.state,
    validFrom: r.validFrom,
    validUntil: r.validUntil,
    schedule: Array.isArray(r.schedule) ? (r.schedule as ScheduleWindow[]) : null,
    allowCloseOpen: r.allowCloseOpen,
    since: r.updatedAt,
    reason: r.reason,
  };
}

type Serialized = Omit<ModuleSettingInput, "validFrom" | "validUntil" | "since"> & { validFrom: string | null; validUntil: string | null; since: string };

function serialize(s: ModuleSettingInput[]): string {
  return JSON.stringify(s.map((x) => ({ ...x, validFrom: x.validFrom?.toISOString() ?? null, validUntil: x.validUntil?.toISOString() ?? null, since: x.since.toISOString() })));
}

export function deserializeSetting(x: Serialized): ModuleSettingInput {
  return { ...x, validFrom: x.validFrom ? new Date(x.validFrom) : null, validUntil: x.validUntil ? new Date(x.validUntil) : null, since: new Date(x.since) };
}

async function loadFromDb(): Promise<ModuleSettingInput[]> {
  const rows = await prisma.moduleSetting.findMany({
    select: { moduleKey: true, level: true, targetId: true, state: true, validFrom: true, validUntil: true, schedule: true, allowCloseOpen: true, updatedAt: true, reason: true },
  });
  return rows.map(toInput);
}

/** Todas las filas de configuración vigentes (caché por versión). */
export async function currentSettings(): Promise<ModuleSettingInput[]> {
  const v = await configVersion();
  const hit = cache.settings.get(v);
  if (hit) return hit;
  let settings: ModuleSettingInput[] | null = null;
  try {
    const r = await sharedRedis();
    const raw = r ? await r.get(redisSettingsKey(v)) : null;
    if (raw) settings = (JSON.parse(raw) as Serialized[]).map(deserializeSetting);
  } catch {
    settings = null;
  }
  if (!settings) {
    settings = await loadFromDb();
    try {
      const r = await sharedRedis();
      if (r) await r.set(redisSettingsKey(v), serialize(settings), "EX", 3600);
    } catch {
      /* solo caché */
    }
  }
  cache.settings.clear(); // solo la versión vigente
  cache.settings.set(v, settings);
  return settings;
}

/**
 * Filas vigentes en un instante pasado (D-062): la sincronización sin conexión valida contra la
 * configuración del momento de captura, reconstruida del historial inmutable `config_changes`.
 */
export async function settingsAt(at: Date): Promise<ModuleSettingInput[]> {
  const later = await prisma.configChange.findFirst({ where: { entityType: "ModuleSetting", at: { gt: at } }, select: { id: true } });
  if (!later) return currentSettings();
  const rows = await prisma.$queryRaw<{ after: Serialized | null }[]>`
    SELECT DISTINCT ON ("entityId") "after"
    FROM "config_changes"
    WHERE "entityType" = 'ModuleSetting' AND "at" <= ${at}
    ORDER BY "entityId", "at" DESC, "id" DESC`;
  return rows.filter((r) => r.after).map((r) => deserializeSetting(r.after!));
}

export interface ConfigTarget {
  organizationId: string;
  siteId: string;
  checkpointId?: string | null;
  timeZone: string;
}

/** Configuración efectiva de todas las acciones para un usuario en un lugar e instante. */
export async function effectiveActions(
  user: Pick<CurrentUser, "id" | "roleId" | "permissions"> | null,
  target: ConfigTarget,
  opts: { at?: Date; historical?: boolean; ignorePermissions?: boolean } = {},
): Promise<Map<string, ActionResolution>> {
  const at = opts.at ?? new Date();
  const settings = opts.historical ? await settingsAt(at) : await currentSettings();
  return resolveAll(settings, {
    organizationId: target.organizationId,
    siteId: target.siteId,
    checkpointId: target.checkpointId ?? null,
    roleId: user?.roleId ?? null,
    userId: user?.id ?? null,
    timeZone: target.timeZone,
    at,
    permissions: opts.ignorePermissions || !user ? null : user.permissions,
  });
}

/** Claves de acción encendidas (para la interfaz y la caché sin conexión de la tableta). */
export function enabledKeys(map: Map<string, ActionResolution>): string[] {
  return MODULE_DEFS.filter((d) => map.get(d.key)?.enabled).map((d) => d.key);
}

/** Lugar de configuración de una caseta. */
export async function checkpointTarget(checkpointId: string): Promise<ConfigTarget | null> {
  const cp = await prisma.checkpoint.findFirst({
    where: { id: checkpointId },
    select: { id: true, siteId: true, site: { select: { organizationId: true, timezone: true } } },
  });
  return cp ? { organizationId: cp.site.organizationId, siteId: cp.siteId, checkpointId: cp.id, timeZone: cp.site.timezone } : null;
}

/** Lugar de configuración de un sitio. */
export async function siteTarget(siteId: string): Promise<ConfigTarget | null> {
  const s = await prisma.site.findFirst({ where: { id: siteId }, select: { id: true, organizationId: true, timezone: true } });
  return s ? { organizationId: s.organizationId, siteId: s.id, checkpointId: null, timeZone: s.timezone } : null;
}
