import { dataSchema, type CustomFieldType, type FieldValidation } from "@/lib/custom-catalogs/schema";

/**
 * Reglas puras de los campos personalizados en registros (C7, D-058). Sin BD: resolución por niveles,
 * claves protegidas y esquema de validación. Se prueban en unitarias.
 */
export type CustomFieldEntity = "ACCESS_RECORD" | "CARGO_ACCESS" | "VEHICLE_ACCESS" | "UTILITY_TRIP";
export const ENTITY_LABEL: Record<CustomFieldEntity, string> = {
  ACCESS_RECORD: "Entrada de personas",
  CARGO_ACCESS: "Entrada de carga",
  VEHICLE_ACCESS: "Entrada de vehículos ligeros",
  UTILITY_TRIP: "Salida de utilitarios",
};

/** Campos fijos de cada formulario: no se pueden duplicar, ocultar ni volver opcionales (§6.2). */
export const PROTECTED_KEYS: Record<CustomFieldEntity, readonly string[]> = {
  ACCESS_RECORD: ["full_name", "fullname", "person_type", "persontype", "id_type", "id_number", "idnumber", "company", "host", "badge", "reason", "photo", "signature", "entry_at", "exit_at", "checkpoint", "guard", "notes", "status", "site", "visit"],
  CARGO_ACCESS: ["driver", "license", "carrier", "tractor_plate", "tractor_economic", "trailer", "seals", "inspection", "movement", "operation", "shipment", "entry_at", "exit_at", "checkpoint", "guard", "status", "site", "dock"],
  VEHICLE_ACCESS: ["plate", "category", "driver", "entry_at", "exit_at", "checkpoint", "guard", "status", "site"],
  UTILITY_TRIP: ["vehicle", "driver", "odometer", "fuel", "departed_at", "returned_at", "checkpoint", "guard", "status", "site"],
};
const RESERVED = new Set(["__proto__", "constructor", "prototype", "proto", "id", "select", "from", "where", "table", "custom_fields"]);

export function keyProblem(entity: CustomFieldEntity, key: string): string | null {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) return "Clave: minúsculas, números y guion bajo (2–40), empieza con letra.";
  if (RESERVED.has(key)) return "Esa clave es una palabra reservada.";
  if (PROTECTED_KEYS[entity].includes(key)) return "Esa clave es un campo fijo del formulario.";
  return null;
}

export interface DefinitionLite {
  id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  validation: FieldValidation | null;
  listCatalogKey: string | null;
  personalData: boolean;
  appliesTo: string[];
  help: string;
  version: number;
  active: boolean;
}

export interface BindingLite {
  definitionId: string;
  level: "ORGANIZATION" | "SITE" | "CHECKPOINT";
  targetId: string;
  state: "ACTIVE" | "INACTIVE";
  required: boolean;
  sortOrder: number;
}

export interface ResolvedField extends DefinitionLite {
  required: boolean;
  sortOrder: number;
}

const ORDER = { ORGANIZATION: 0, SITE: 1, CHECKPOINT: 2 } as const;

/**
 * Campos que aplican en un lugar: hace falta una vinculación ACTIVA en su linaje (organización → sitio
 * → caseta) y ninguna INACTIVA (lo apagado arriba no se reactiva abajo). Obligatorio y orden salen de
 * la vinculación activa más baja. Sin vinculaciones = no se pide (los campos son opcionales por diseño).
 */
export function resolveFields(defs: readonly DefinitionLite[], bindings: readonly BindingLite[], place: { organizationId: string; siteId: string; checkpointId?: string | null }, appliesTo?: string | null): ResolvedField[] {
  const target = { ORGANIZATION: place.organizationId, SITE: place.siteId, CHECKPOINT: place.checkpointId ?? null };
  const out: ResolvedField[] = [];
  for (const d of defs) {
    if (!d.active) continue;
    if (appliesTo && d.appliesTo.length && !d.appliesTo.includes(appliesTo)) continue;
    const mine = bindings.filter((b) => b.definitionId === d.id && target[b.level] === b.targetId).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
    if (!mine.length || mine.some((b) => b.state === "INACTIVE")) continue;
    const low = mine[mine.length - 1]!;
    out.push({ ...d, required: mine.some((b) => b.required), sortOrder: low.sortOrder });
  }
  return out.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, "es"));
}

/** Esquema Zod de los valores (mismo en Server Actions y `/api/caseta/sync`). */
export function customFieldsSchema(fields: readonly ResolvedField[], listCodes: Record<string, readonly string[]> = {}, opts: { lenient?: boolean } = {}) {
  return dataSchema(fields.map((f) => ({ key: f.key, label: f.label, type: f.type, required: opts.lenient ? false : f.required, validation: f.validation, listCodes: f.listCatalogKey ? listCodes[f.listCatalogKey] : undefined })));
}
