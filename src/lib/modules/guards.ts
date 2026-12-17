import "server-only";
import type { CurrentUser } from "@/lib/auth/load-user";
import { log } from "@/lib/log";
import { prisma } from "@/lib/db";
import { canCloseOpen, describeBlock, type ActionResolution } from "./resolve";
import { effectiveActions, siteTarget, type ConfigTarget } from "./service";

/**
 * Guardias de configuración en el servidor (docs/CONFIGURACION_MODULOS.md §4).
 * Toda acción de caseta valida su clave aquí, además del permiso: aunque la interfaz oculte el
 * botón, una petición directa (Server Action, API o sincronización sin conexión) se rechaza.
 */

export class ModuleDisabledError extends Error {
  readonly status = 403;
  constructor(
    message: string,
    readonly actionKey: string,
  ) {
    super(message);
    this.name = "ModuleDisabledError";
  }
}

export interface GuardOptions {
  /** Instante del registro (sincronización sin conexión): valida contra la configuración de ese momento (D-062). */
  at?: Date;
  /** Apertura del registro que se cierra: permite salidas de lo abierto antes de desactivar. */
  openedAt?: Date | null;
}

type CheckpointLike = { id: string; siteId: string; site: { organizationId: string; timezone: string } };

export function targetOfCheckpoint(cp: CheckpointLike): ConfigTarget {
  return { organizationId: cp.site.organizationId, siteId: cp.siteId, checkpointId: cp.id, timeZone: cp.site.timezone };
}

function check(user: CurrentUser, map: Map<string, ActionResolution>, keys: readonly string[], target: ConfigTarget, opts: GuardOptions) {
  for (const key of keys) {
    const r = map.get(key);
    if (!r) throw new ModuleDisabledError("Acción no registrada.", key);
    if (r.enabled) continue;
    if (opts.openedAt && canCloseOpen(r, opts.openedAt)) continue;
    // Los permisos los valida requirePermission; aquí solo informamos la causa de configuración
    const cfg = { ...r, causes: r.causes.filter((c) => c.code !== "permission") };
    if (cfg.causes.length === 0) continue;
    log.warn("config.action_denied", { userId: user.id, action: key, siteId: target.siteId, checkpointId: target.checkpointId, cause: cfg.causes[0]?.code });
    throw new ModuleDisabledError(describeBlock(cfg), key);
  }
}

/** Exige que las acciones estén activas en la caseta (ya resuelta y autorizada con resolveCheckpoint). */
export async function assertCheckpointActions(user: CurrentUser, cp: CheckpointLike, keys: string | readonly string[], opts: GuardOptions = {}): Promise<void> {
  const list = typeof keys === "string" ? [keys] : keys;
  const target = targetOfCheckpoint(cp);
  const map = await effectiveActions(user, target, { at: opts.at, historical: !!opts.at, ignorePermissions: true });
  check(user, map, list, target, opts);
}

/** ¿Está activa la acción en la caseta? (sin lanzar; para reglas condicionales como el gafete). */
export async function enabledAt(user: CurrentUser, cp: CheckpointLike, key: string, opts: GuardOptions = {}): Promise<boolean> {
  const map = await effectiveActions(user, targetOfCheckpoint(cp), { at: opts.at, historical: !!opts.at, ignorePermissions: true });
  return !!map.get(key)?.enabled;
}

/** Exige que las acciones estén activas en el sitio (módulos de sitio: visitas, monitor, analítica…). */
export async function assertSiteActions(user: CurrentUser, siteId: string, keys: string | readonly string[]): Promise<void> {
  const list = typeof keys === "string" ? [keys] : keys;
  const target = await siteTarget(siteId);
  if (!target) throw new ModuleDisabledError("El sitio no existe.", list[0] ?? "");
  const map = await effectiveActions(user, target, { ignorePermissions: true });
  check(user, map, list, target, {});
}

/** Por cada acción, los sitios (de la lista, en su orden) donde está activa. Una sola consulta de sitios. */
export async function sitesWithActions(user: CurrentUser, siteIds: readonly string[], keys: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(keys.map((k) => [k, []]));
  if (siteIds.length === 0 || keys.length === 0) return out;
  const rows = await prisma.site.findMany({ where: { id: { in: [...siteIds] } }, select: { id: true, organizationId: true, timezone: true } });
  const byId = new Map(rows.map((s) => [s.id, s]));
  for (const id of siteIds) {
    const s = byId.get(id);
    if (!s) continue;
    const map = await effectiveActions(user, { organizationId: s.organizationId, siteId: s.id, checkpointId: null, timeZone: s.timezone }, { ignorePermissions: true });
    for (const k of keys) if (map.get(k)?.enabled) out.get(k)!.push(id);
  }
  return out;
}

/** Sitios (de una lista) donde la acción está activa; para filtrar vistas multi-sitio. */
export async function sitesWithAction(user: CurrentUser, siteIds: readonly string[], key: string): Promise<string[]> {
  return (await sitesWithActions(user, siteIds, [key])).get(key) ?? [];
}

/** Acciones activas para mostrar en pantalla (incluye permisos del usuario). */
export async function checkpointView(user: CurrentUser, cp: CheckpointLike): Promise<Map<string, ActionResolution>> {
  return effectiveActions(user, targetOfCheckpoint(cp));
}
