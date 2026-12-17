import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, type Tx } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { uniqueViolationTarget } from "@/lib/db-errors";
import { diff } from "@/lib/audit-core";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { buildCatalogSchema, fieldErrors } from "./schema";
import type { CatalogDef, CatalogValues, FieldDef, Option } from "./types";
import { ModuleDisabledError, assertSiteActions, sitesWithAction } from "@/lib/modules/guards";

/**
 * Módulo del catálogo activo: en el sitio del registro o, si es global o es una consulta,
 * en al menos un sitio del alcance del usuario.
 */
async function assertCatalogModule(def: CatalogDef, user: CurrentUser, mode: "view" | "manage", siteId?: string | null) {
  const key = def.moduleActions?.[mode];
  if (!key) return;
  try {
    if (siteId) return await assertSiteActions(user, siteId, key);
    const sites = user.siteIds ?? (await prisma.site.findMany({ where: { deletedAt: null }, select: { id: true } })).map((s) => s.id);
    if ((await sitesWithAction(user, sites, key)).length === 0) throw new ModuleDisabledError("Esta función está desactivada en la configuración de módulos.", key);
  } catch (e) {
    if (e instanceof ModuleDisabledError) throw new ForbiddenError(e.message);
    throw e;
  }
}

class SystemValueError extends Error {}

/** Interfaz mínima de un delegate de Prisma usada por el motor genérico (D-015). */
interface Delegate {
  findMany(args: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  findFirst(args: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  count(args: Record<string, unknown>): Promise<number>;
  create(args: Record<string, unknown>): Promise<Record<string, unknown>>;
  update(args: Record<string, unknown>): Promise<Record<string, unknown>>;
}

function delegate(client: Tx, model: string): Delegate {
  const d = (client as unknown as Record<string, Delegate | undefined>)[model];
  if (!d) throw new Error(`Modelo desconocido: ${model}`);
  return d;
}

const ENTITY_NAMES: Record<string, string> = {
  site: "Site",
  zone: "Zone",
  dock: "Dock",
  checkpoint: "Checkpoint",
  device: "Device",
  shift: "Shift",
  company: "Company",
  document: "Document",
  employee: "Employee",
  person: "Person",
  vehicle: "Vehicle",
  trailer: "Trailer",
  accessLevel: "AccessLevel",
  badge: "Badge",
  restrictedEntry: "RestrictedEntry",
  identificationType: "IdentificationType",
  visitReason: "VisitReason",
  movementType: "MovementType",
  operationType: "OperationType",
  overstayRule: "OverstayRule",
};
export const entityName = (def: CatalogDef) => ENTITY_NAMES[def.model] ?? def.model;

/** "company.legalName" → { company: { legalName: value } } */
function nestPath(path: string, value: unknown): Record<string, unknown> {
  return path
    .split(".")
    .reverse()
    .reduce<unknown>((acc, key) => ({ [key]: acc }), value) as Record<string, unknown>;
}

function scopeWhere(def: CatalogDef, user: CurrentUser): Record<string, unknown> {
  if (!def.siteScope || user.siteIds === null) return {};
  return def.siteScope.where(user.siteIds);
}

function baseWhere(def: CatalogDef, user: CurrentUser): { AND: Record<string, unknown>[] } {
  const and: Record<string, unknown>[] = [];
  if (def.deleteMode === "deletedAt") and.push({ deletedAt: null });
  if (def.baseWhere) and.push(def.baseWhere);
  const scope = scopeWhere(def, user);
  if (Object.keys(scope).length) and.push(scope);
  return { AND: and };
}

export interface ListParams {
  q?: string;
  page?: number;
  pageSize?: number;
}

export async function listCatalog(def: CatalogDef, user: CurrentUser, params: ListParams) {
  await assertCatalogModule(def, user, "view");
  const pageSize = Math.min(Math.max(params.pageSize ?? 25, 5), 100);
  const page = Math.max(params.page ?? 1, 1);
  const where = baseWhere(def, user);
  const q = params.q?.trim();
  if (q && def.searchFields.length) {
    where.AND.push({ OR: def.searchFields.map((p) => nestPath(p, { contains: q, mode: "insensitive" })) });
  }
  const d = delegate(prisma, def.model);
  const [rows, total] = await Promise.all([
    d.findMany({ where, include: def.include, orderBy: def.orderBy, skip: (page - 1) * pageSize, take: pageSize }),
    d.count({ where }),
  ]);
  return { rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getCatalogRecord(def: CatalogDef, user: CurrentUser, id: string) {
  await assertCatalogModule(def, user, "view");
  const where = { ...baseWhere(def, user), id };
  return delegate(prisma, def.model).findFirst({ where, include: def.include });
}

/** Opciones de los campos relación, filtradas por alcance del usuario. */
export async function loadRelationOptions(def: CatalogDef, user: CurrentUser): Promise<Record<string, Option[]>> {
  const out: Record<string, Option[]> = {};
  await Promise.all(
    def.fields
      .filter((f): f is FieldDef & { relation: NonNullable<FieldDef["relation"]> } => f.type === "relation" && !!f.relation)
      .map(async (f) => {
        const rel = f.relation;
        let where: Record<string, unknown> = { ...(rel.where ?? {}) };
        if (rel.siteScoped && user.siteIds !== null) {
          where = { ...where, ...(rel.model === "site" ? { id: { in: user.siteIds } } : { siteId: { in: user.siteIds } }) };
        }
        const rows = await delegate(prisma, rel.model).findMany({ where, select: rel.select, orderBy: rel.orderBy, take: 2000 });
        out[f.name] = rows.map((r) => ({ value: String(r.id), label: rel.label(r) }));
      }),
  );
  return out;
}

/** Valores con significado en código (D-061): se renombran, reordenan y restringen, pero no cambian clave ni comportamiento ni se dan de baja. */
const SYSTEM_VALUES: Record<string, ReadonlySet<string>> = {
  movementType: new Set(["LOAD", "UNLOAD", "EMPTY", "TRAILER_SWAP", "YARD_MOVE"]),
};
function systemValueProblem(def: CatalogDef, before: Record<string, unknown>, data: Record<string, unknown> | null): string | null {
  const codes = SYSTEM_VALUES[def.model];
  if (!codes || !codes.has(String(before.code))) return null;
  if (!data) return "Es un valor del sistema: no se da de baja (puedes restringirlo por caseta).";
  if ("code" in data && data.code !== before.code) return "Es un valor del sistema: su clave no cambia.";
  if ("behavior" in data && data.behavior !== before.behavior) return "Es un valor del sistema: su comportamiento no cambia.";
  if (data.active === false) return "Es un valor del sistema: no se desactiva (puedes restringirlo por caseta).";
  if ("siteId" in data && data.siteId) return "Es un valor del sistema: aplica a todos los sitios.";
  return null;
}

export type SaveResult =
  | { ok: true; id: string }
  | { ok: false; message: string; errors?: Record<string, string> };

function defaultData(def: CatalogDef, values: CatalogValues, mode: "create" | "update") {
  if (mode === "create") return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
  // En edición, los opcionales vacíos se guardan como null para poder borrarlos
  return Object.fromEntries(def.fields.map((f) => [f.name, values[f.name] === undefined ? null : values[f.name]]));
}

function uniqueViolationMessage(err: Prisma.PrismaClientKnownRequestError, def: CatalogDef): string {
  // Prisma 7 (adaptador pg) informa el índice, no los campos: se buscan los campos del catálogo en él
  const target = uniqueViolationTarget(err) ?? "";
  const fields = def.fields
    .filter((f) => target.split(/[_,]/).includes(f.name))
    .map((f) => f.label)
    .join(", ");
  return `Ya existe un registro con el mismo valor${fields ? ` en: ${fields}` : ""}.`;
}

async function assertSiteAllowed(def: CatalogDef, user: CurrentUser, values: CatalogValues) {
  if (!def.siteScope) return;
  const siteId = await def.siteScope.siteIdOf(values);
  if (user.siteIds === null) return;
  if (siteId === null) {
    if (!def.siteScope.allowGlobal) throw new ForbiddenError("Solo un usuario con alcance organizacional puede hacer esto.");
    return;
  }
  if (!user.siteIds.includes(siteId)) throw new ForbiddenError("No tienes acceso a ese sitio.");
}

export async function saveCatalogRecord(
  def: CatalogDef,
  user: CurrentUser,
  id: string | null,
  raw: Record<string, unknown>,
): Promise<SaveResult> {
  if (!user.permissions.has(def.managePermission)) throw new ForbiddenError();
  const parsed = buildCatalogSchema(def.fields).safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  }
  const values = parsed.data as CatalogValues;
  const cross = def.crossValidate?.(values);
  if (cross) {
    const errors = Object.fromEntries(Object.entries(cross).filter((e): e is [string, string] => typeof e[1] === "string"));
    return { ok: false, message: "Revisa los campos marcados.", errors };
  }

  await assertSiteAllowed(def, user, values);
  await assertCatalogModule(def, user, "manage", def.siteScope ? await def.siteScope.siteIdOf(values) : null);
  const mode = id ? "update" : "create";
  const data = def.toData ? def.toData(values, { userId: user.id, mode }) : defaultData(def, values, mode);
  const entity = entityName(def);

  try {
    const saved = await prisma.$transaction(async (tx) => {
      const d = delegate(tx, def.model);
      if (id) {
        const before = await d.findFirst({ where: { ...baseWhere(def, user), id } });
        if (!before) throw new ForbiddenError("El registro no existe o no tienes acceso.");
        const sys = systemValueProblem(def, before, data);
        if (sys) throw new SystemValueError(sys);
        const after = await d.update({ where: { id }, data });
        const changes = diff(before, after);
        await writeAudit(
          { userId: user.id, action: "UPDATE", entityType: entity, entityId: id, before: changes.before, after: changes.after },
          tx,
        );
        return after;
      }
      const created = await d.create({ data });
      await writeAudit({ userId: user.id, action: "CREATE", entityType: entity, entityId: String(created.id), after: created }, tx);
      return created;
    });
    return { ok: true, id: String(saved.id) };
  } catch (err) {
    if (err instanceof SystemValueError) return { ok: false, message: err.message };
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === "P2002") return { ok: false, message: uniqueViolationMessage(err, def) };
      if (err.code === "P2003" || err.code === "P2025") return { ok: false, message: "Una referencia seleccionada no es válida." };
    }
    throw err;
  }
}

export async function deactivateCatalogRecord(def: CatalogDef, user: CurrentUser, id: string): Promise<SaveResult> {
  if (!user.permissions.has(def.managePermission)) throw new ForbiddenError();
  await assertCatalogModule(def, user, "manage");
  const entity = entityName(def);
  return prisma.$transaction(async (tx) => {
    const d = delegate(tx, def.model);
    const before = await d.findFirst({ where: { ...baseWhere(def, user), id } });
    if (!before) return { ok: false, message: "El registro no existe o no tienes acceso." } as const;
    const sys = systemValueProblem(def, before, null);
    if (sys) return { ok: false, message: sys } as const;
    if (def.model === "badge" && before.status === "ASSIGNED") {
      return { ok: false, message: "No se puede dar de baja un gafete asignado." } as const;
    }
    const data = def.deleteMode === "deletedAt" ? { deletedAt: new Date() } : { active: false };
    await d.update({ where: { id }, data });
    await writeAudit({ userId: user.id, action: "DELETE", entityType: entity, entityId: id, before, after: data }, tx);
    return { ok: true, id } as const;
  });
}

/** Todos los registros del alcance del usuario (exportación Excel, máx. 5,000). */
export async function listAllForExport(def: CatalogDef, user: CurrentUser) {
  await assertCatalogModule(def, user, "view");
  return delegate(prisma, def.model).findMany({ where: baseWhere(def, user), orderBy: def.orderBy, take: 5000 });
}

export interface ImportRowResult {
  row: number;
  action: "create" | "update" | "error";
  message?: string;
}

/**
 * Importación Excel (C5): valida cada fila como el formulario (Zod, reglas cruzadas, alcance de sitio,
 * valores de sistema) y, si `apply` y no hay errores, aplica todo en una transacción con una entrada
 * de bitácora. Coincidencia: Id de la hoja → clave (code) → nombre.
 */
export async function importCatalogRows(
  def: CatalogDef,
  user: CurrentUser,
  rows: { row: number; id: string | null; raw: Record<string, unknown> }[],
  apply: boolean,
): Promise<{ results: ImportRowResult[]; created: number; updated: number; applied: boolean }> {
  if (!user.permissions.has(def.managePermission)) throw new ForbiddenError();
  await assertCatalogModule(def, user, "manage");
  const schema = buildCatalogSchema(def.fields);
  const keyField = def.fields.some((f) => f.name === "code") ? "code" : def.fields.some((f) => f.name === "name") ? "name" : null;
  const d = delegate(prisma, def.model);
  const results: ImportRowResult[] = [];
  const plan: { row: number; id: string | null; data: Record<string, unknown> }[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const bad = Object.entries(r.raw).find(([, v]) => typeof v === "string" && v.startsWith("?"));
    if (bad) {
      results.push({ row: r.row, action: "error", message: `${def.fields.find((f) => f.name === bad[0])?.label ?? bad[0]}: "${String(bad[1]).slice(1)}" no existe.` });
      continue;
    }
    const parsed = schema.safeParse(r.raw);
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error);
      results.push({ row: r.row, action: "error", message: Object.entries(errs).map(([k, m]) => `${def.fields.find((f) => f.name === k)?.label ?? k}: ${m}`).join("; ") });
      continue;
    }
    const values = parsed.data as CatalogValues;
    const cross = def.crossValidate?.(values);
    if (cross) {
      results.push({ row: r.row, action: "error", message: Object.values(cross).filter(Boolean).join("; ") });
      continue;
    }
    try {
      await assertSiteAllowed(def, user, values);
    } catch (e) {
      results.push({ row: r.row, action: "error", message: e instanceof Error ? e.message : "Sin acceso." });
      continue;
    }
    const key = keyField ? String(values[keyField] ?? "") : "";
    if (key && seen.has(key.toLowerCase())) {
      results.push({ row: r.row, action: "error", message: "Valor repetido en el archivo." });
      continue;
    }
    if (key) seen.add(key.toLowerCase());
    const existing = r.id
      ? await d.findFirst({ where: { ...baseWhere(def, user), id: r.id } })
      : keyField && key
        ? await d.findFirst({ where: { ...baseWhere(def, user), [keyField]: { equals: key, mode: "insensitive" } } })
        : null;
    if (r.id && !existing) {
      results.push({ row: r.row, action: "error", message: "El Id no existe o está fuera de tu alcance." });
      continue;
    }
    const mode = existing ? "update" : "create";
    const data = def.toData ? def.toData(values, { userId: user.id, mode }) : defaultData(def, values, mode);
    const sys = existing ? systemValueProblem(def, existing, data) : null;
    if (sys) {
      results.push({ row: r.row, action: "error", message: sys });
      continue;
    }
    plan.push({ row: r.row, id: existing ? String(existing.id) : null, data });
    results.push({ row: r.row, action: mode });
  }
  const created = plan.filter((p) => !p.id).length;
  const updated = plan.length - created;
  if (!apply || results.some((r) => r.action === "error")) return { results, created, updated, applied: false };
  try {
    await prisma.$transaction(
      async (tx) => {
        const t = delegate(tx, def.model);
        for (const p of plan) {
          if (p.id) await t.update({ where: { id: p.id }, data: p.data });
          else await t.create({ data: p.data });
        }
        await writeAudit({ userId: user.id, action: "IMPORT", entityType: entityName(def), entityId: null, after: { catalog: def.key, created, updated } }, tx);
      },
      { timeout: 120_000 },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { results: [{ row: 0, action: "error", message: uniqueViolationMessage(err, def) }], created: 0, updated: 0, applied: false };
    }
    throw err;
  }
  return { results, created, updated, applied: true };
}
