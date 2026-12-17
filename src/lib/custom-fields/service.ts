import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { decryptField, encryptField, isEncrypted } from "@/lib/security/field-crypto";
import { maskTail } from "@/lib/mask";
import type { FieldValidation } from "@/lib/custom-catalogs/schema";
import { customFieldsSchema, resolveFields, type BindingLite, type CustomFieldEntity, type DefinitionLite, type ResolvedField } from "./rules";

/** Campos personalizados (C7): resolución, validación, cifrado de datos personales y presentación. */
export class CustomFieldsError extends Error {}

const encKey = (key: string) => `custom:${key}`;

async function definitions(entity: CustomFieldEntity, includeInactive = false): Promise<DefinitionLite[]> {
  const rows = await prisma.customFieldDefinition.findMany({ where: { entity, ...(includeInactive ? {} : { active: true }) }, orderBy: { label: "asc" } });
  return rows.map((r) => ({ ...r, validation: (r.validation as FieldValidation | null) ?? null }));
}

export interface Place {
  siteId: string;
  checkpointId?: string | null;
}

/** Campos que se piden en un lugar (con las opciones de sus listas). */
export async function activeCustomFields(entity: CustomFieldEntity, place: Place, appliesTo?: string | null): Promise<(ResolvedField & { options?: { value: string; label: string }[] })[]> {
  const site = await prisma.site.findFirst({ where: { id: place.siteId }, select: { organizationId: true } });
  if (!site) return [];
  const defs = await definitions(entity);
  if (!defs.length) return [];
  const bindings = (await prisma.customFieldBinding.findMany({ where: { definitionId: { in: defs.map((d) => d.id) } } })) as BindingLite[];
  const fields = resolveFields(defs, bindings, { organizationId: site.organizationId, siteId: place.siteId, checkpointId: place.checkpointId }, appliesTo);
  return Promise.all(
    fields.map(async (f) =>
      f.listCatalogKey
        ? {
            ...f,
            options: (
              await prisma.customCatalogValue.findMany({
                where: { catalog: { key: f.listCatalogKey }, active: true, OR: [{ siteId: null }, { siteId: place.siteId }] },
                orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
                select: { code: true, label: true },
              })
            ).map((o) => ({ value: o.code, label: o.label })),
          }
        : f,
    ),
  );
}

/**
 * Valida los valores capturados contra la definición vigente y cifra los datos personales.
 * `lenient` (sincronización sin conexión): no exige obligatorios que no existían al capturar.
 */
export async function validateCustomFields(entity: CustomFieldEntity, place: Place, raw: unknown, opts: { appliesTo?: string | null; lenient?: boolean } = {}): Promise<{ values: Record<string, unknown>; version: number }> {
  const fields = await activeCustomFields(entity, place, opts.appliesTo);
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const unknownKeys = Object.keys(input).filter((k) => !fields.some((f) => f.key === k) && input[k] !== "" && input[k] !== null && input[k] !== undefined);
  if (unknownKeys.length && !opts.lenient) throw new CustomFieldsError(`Campos no permitidos en esta caseta: ${unknownKeys.join(", ")}.`);
  const codes = Object.fromEntries(fields.filter((f) => f.options).map((f) => [f.listCatalogKey!, f.options!.map((o) => o.value)]));
  const parsed = customFieldsSchema(fields, codes, { lenient: opts.lenient }).safeParse(input);
  if (!parsed.success) throw new CustomFieldsError(parsed.error.issues.map((i) => i.message).join(" · "));
  const values: Record<string, unknown> = {};
  for (const f of fields) {
    const v = (parsed.data as Record<string, unknown>)[f.key];
    if (v === undefined) continue;
    values[f.key] = f.personalData && typeof v !== "boolean" ? encryptField(encKey(f.key), String(v)) : v;
  }
  return { values, version: Math.max(0, ...fields.map((f) => f.version)) };
}

export interface DisplayField {
  key: string;
  label: string;
  value: string;
  personal: boolean;
}

/** Valores para mostrar con sus etiquetas (también de campos ya dados de baja). Datos personales enmascarados salvo `reveal`. */
export async function displayCustomFields(entity: CustomFieldEntity, values: unknown, opts: { reveal?: boolean } = {}): Promise<DisplayField[]> {
  if (!values || typeof values !== "object") return [];
  const v = values as Record<string, unknown>;
  const keys = Object.keys(v);
  if (!keys.length) return [];
  const defs = await prisma.customFieldDefinition.findMany({ where: { entity, key: { in: keys } } });
  const lists = defs.filter((d) => d.listCatalogKey);
  const labels = new Map<string, string>();
  for (const d of lists) {
    const code = v[d.key];
    if (typeof code !== "string") continue;
    const row = await prisma.customCatalogValue.findFirst({ where: { catalog: { key: d.listCatalogKey! }, code }, select: { label: true } });
    if (row) labels.set(d.key, row.label);
  }
  return keys.map((k) => {
    const d = defs.find((x) => x.key === k);
    let raw = v[k];
    if (typeof raw === "string" && isEncrypted(raw)) raw = opts.reveal ? decryptField(encKey(k), raw) : maskTail(decryptField(encKey(k), raw));
    const value = raw === null ? "(anonimizado)" : typeof raw === "boolean" ? (raw ? "Sí" : "No") : labels.get(k) ?? String(raw ?? "");
    return { key: k, label: d?.label ?? k, value, personal: !!d?.personalData };
  });
}

/** Claves con datos personales (anonimización/ARCO). */
export async function personalKeys(entity: CustomFieldEntity): Promise<string[]> {
  return (await prisma.customFieldDefinition.findMany({ where: { entity, personalData: true }, select: { key: true } })).map((d) => d.key);
}

const TABLE: Record<CustomFieldEntity, Prisma.Sql> = {
  ACCESS_RECORD: Prisma.sql`access_records`,
  CARGO_ACCESS: Prisma.sql`cargo_access`,
  VEHICLE_ACCESS: Prisma.sql`vehicle_access`,
  UTILITY_TRIP: Prisma.sql`utility_trips`,
};

/**
 * Filtro de búsqueda por valor exacto (solo campos que no son datos personales). Usa el índice GIN
 * (`customFields @> {...}`) y devuelve un filtro por ids para Prisma; corre dentro del alcance RLS del llamador.
 */
export async function customFieldFilter(entity: CustomFieldEntity, key: string | undefined, value: string | undefined, siteIds: string[] | null): Promise<Record<string, unknown> | null> {
  if (!key || !value || !/^[a-z][a-z0-9_]{1,39}$/.test(key)) return null;
  const d = await prisma.customFieldDefinition.findFirst({ where: { entity, key } });
  if (!d || d.personalData) return null;
  const typed: unknown = d.type === "NUMBER" ? Number(value) : d.type === "BOOLEAN" ? value === "si" || value === "true" : value.trim().slice(0, 200);
  const probe = JSON.stringify({ [key]: typed });
  const scope = siteIds ? Prisma.sql`AND "siteId" IN (${Prisma.join(siteIds.length ? siteIds : ["-"])})` : Prisma.empty;
  const rows = await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM ${TABLE[entity]} WHERE "customFields" @> ${probe}::jsonb ${scope} LIMIT 5000`;
  return { id: { in: rows.map((r) => r.id) } };
}

/** Campos activos en forma serializable para un formulario cliente (sin ids ni datos internos). */
export async function customFieldsForForm(entity: CustomFieldEntity, place: Place): Promise<import("@/components/caseta/custom-fields").CustomFieldUi[]> {
  const fields = await activeCustomFields(entity, place);
  return fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    required: f.required,
    help: f.help,
    appliesTo: f.appliesTo,
    options: f.options,
    min: f.validation?.min,
    max: f.validation?.max,
    maxLength: f.validation?.maxLength,
  }));
}

const ANON_TABLE: Record<CustomFieldEntity, Prisma.Sql> = TABLE;

/**
 * Anonimización / ARCO: pone en null los campos personalizados marcados como datos personales en los
 * registros indicados (el trigger de registros cerrados solo permite eso). No lee los valores cifrados.
 */
export async function anonymizeCustomFields(db: Pick<typeof prisma, "$executeRaw" | "customFieldDefinition">, entity: CustomFieldEntity, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const keys = (await db.customFieldDefinition.findMany({ where: { entity, personalData: true }, select: { key: true } })).map((d) => d.key);
  if (!keys.length) return 0;
  return db.$executeRaw`UPDATE ${ANON_TABLE[entity]} SET "customFields" = (
      SELECT jsonb_object_agg(e.k, CASE WHEN e.k = ANY(${keys}::text[]) THEN 'null'::jsonb ELSE e.v END) FROM jsonb_each("customFields") AS e(k, v))
    WHERE id = ANY(${ids}::text[]) AND "customFields" ?| ${keys}::text[]`;
}
