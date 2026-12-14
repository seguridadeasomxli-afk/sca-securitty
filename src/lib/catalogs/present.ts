import type { CatalogDef, ColumnDef, FieldDef } from "./types";

/** Versión serializable de FieldDef para componentes cliente. */
export type ClientField = Pick<
  FieldDef,
  "name" | "label" | "type" | "required" | "options" | "help" | "placeholder" | "wide" | "defaultValue" | "maxLength" | "min" | "max" | "uppercase"
>;

export function toClientFields(def: CatalogDef): ClientField[] {
  return def.fields.map((f) => ({
    name: f.name,
    label: f.label,
    type: f.type,
    required: f.required,
    options: f.options,
    help: f.help,
    placeholder: f.placeholder,
    wide: f.wide,
    defaultValue: f.defaultValue,
    maxLength: f.maxLength,
    min: f.min,
    max: f.max,
    uppercase: f.uppercase,
  }));
}

export type FormValues = Record<string, string | boolean | string[]>;

/** Registro de BD → valores de formulario (strings). */
export function recordToFormValues(fields: FieldDef[], record: Record<string, unknown>): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    const v = record[f.name];
    if (v === null || v === undefined) out[f.name] = f.type === "boolean" ? false : f.type === "multiselect" ? [] : "";
    else if (v instanceof Date) out[f.name] = v.toISOString().slice(0, 10);
    else if (typeof v === "boolean") out[f.name] = v;
    else if (Array.isArray(v)) out[f.name] = v.map(String);
    else out[f.name] = String(v);
  }
  return out;
}

export function defaultFormValues(fields: FieldDef[]): FormValues {
  const out: FormValues = {};
  for (const f of fields) {
    if (f.defaultValue !== undefined) {
      out[f.name] = typeof f.defaultValue === "number" ? String(f.defaultValue) : f.defaultValue;
    } else out[f.name] = f.type === "boolean" ? false : f.type === "multiselect" ? [] : "";
  }
  return out;
}

export function getPath(row: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), row);
}

export type ExpiryState = "expired" | "soon" | "ok";

export function expiryState(date: Date, now = new Date(), soonDays = 30): ExpiryState {
  const diff = date.getTime() - now.getTime();
  if (diff < 0) return "expired";
  if (diff <= soonDays * 86_400_000) return "soon";
  return "ok";
}

export type { ColumnDef };
