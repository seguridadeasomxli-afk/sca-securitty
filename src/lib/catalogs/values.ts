import "server-only";
import { prisma } from "@/lib/db";
import { AccessError } from "@/lib/access/errors";

/**
 * Valores de catálogo configurables (C5, docs/CONFIGURACION_MODULOS.md §5.1): orden, alcance por
 * sitio y disponibilidad por sitio/caseta (`catalog_restrictions`, intersección hacia abajo).
 * Las pantallas de caseta ofrecen solo lo disponible y el servidor lo vuelve a validar.
 */
export const VALUE_CATALOGS = {
  "tipos-identificacion": "identificationType",
  "motivos-visita": "visitReason",
  "tipos-movimiento": "movementType",
  "tipos-operacion": "operationType",
} as const;
export type ValueCatalogKey = keyof typeof VALUE_CATALOGS;
export const isValueCatalog = (k: string): k is ValueCatalogKey => k in VALUE_CATALOGS;

export interface CatalogValue {
  id: string;
  code: string | null;
  name: string;
  behavior: string | null;
}

interface Place {
  siteId: string;
  checkpointId?: string | null;
}

type Row = { id: string; name: string; code?: string | null; behavior?: string | null };
type Finder = { findMany(args: object): Promise<Row[]> };

/** Ids permitidos por las restricciones del sitio y de la caseta (null = sin restricción). */
export async function allowedIds(catalogKey: ValueCatalogKey, place: Place): Promise<Set<string> | null> {
  const targets = [{ level: "SITE" as const, targetId: place.siteId }, ...(place.checkpointId ? [{ level: "CHECKPOINT" as const, targetId: place.checkpointId }] : [])];
  const rows: { allowedIds: string[] }[] = await prisma.catalogRestriction.findMany({ where: { catalogKey, OR: targets }, select: { allowedIds: true } });
  if (!rows.length) return null;
  let out: string[] | null = null;
  for (const r of rows) {
    const s = new Set<string>(r.allowedIds);
    out = out === null ? [...s] : out.filter((x: string) => s.has(x));
  }
  return out ? new Set(out) : null;
}

/** Valores activos, del alcance del lugar y disponibles ahí, en su orden configurado. */
export async function availableValues(catalogKey: ValueCatalogKey, place: Place): Promise<CatalogValue[]> {
  const d = (prisma as unknown as Record<string, Finder>)[VALUE_CATALOGS[catalogKey]]!;
  const [rows, allowed] = await Promise.all([
    d.findMany({ where: { active: true, OR: [{ siteId: null }, { siteId: place.siteId }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    allowedIds(catalogKey, place),
  ]);
  return rows.filter((r) => !allowed || allowed.has(r.id)).map((r) => ({ id: r.id, name: r.name, code: r.code ?? null, behavior: r.behavior ?? null }));
}

const LABEL: Record<ValueCatalogKey, string> = {
  "tipos-identificacion": "El tipo de identificación",
  "motivos-visita": "El motivo de visita",
  "tipos-movimiento": "El tipo de movimiento",
  "tipos-operacion": "El tipo de operación",
};

/** Lanza AccessError si el valor no se ofrece en ese lugar (inactivo, de otro sitio o restringido). */
export async function assertValueAvailable(catalogKey: ValueCatalogKey, id: string | null | undefined, place: Place): Promise<CatalogValue | null> {
  if (!id) return null;
  const v = (await availableValues(catalogKey, place)).find((x) => x.id === id);
  if (!v) throw new AccessError(`${LABEL[catalogKey]} elegido no está disponible en esta caseta.`);
  return v;
}

/** Comportamiento en código de un tipo de movimiento (un valor nuevo "se comporta como" uno del sistema). */
export const movementBehavior = (m: { code: string; behavior?: string | null }) => m.behavior ?? m.code;
