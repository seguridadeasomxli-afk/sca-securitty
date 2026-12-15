import { z } from "zod";
import type { FieldDef } from "./types";

/**
 * Genera el esquema Zod de un catálogo a partir de sus campos. Acepta valores
 * provenientes de FormData (strings) y los normaliza al tipo correcto.
 */

const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** Fecha sin hora: se guarda a las 12:00 UTC para que no cambie de día en ninguna zona de México (D-018). */
export function dateOnlyToUtcNoon(ymd: string): Date {
  return new Date(`${ymd}T12:00:00.000Z`);
}

function fieldSchema(f: FieldDef): z.ZodTypeAny {
  let s: z.ZodTypeAny;
  switch (f.type) {
    case "text":
    case "textarea": {
      let str = z.string().trim();
      if (f.maxLength) str = str.max(f.maxLength, `Máximo ${f.maxLength} caracteres`);
      if (f.required) str = str.min(1, "Campo obligatorio");
      let out: z.ZodType<string, string> = f.uppercase ? str.transform((v) => v.toUpperCase()) : str;
      if (f.pattern) {
        const re = f.pattern;
        out = out.refine((v: string) => v === "" || re.test(v), f.patternMessage ?? "Formato inválido");
      }
      if (f.validate) {
        const fn = f.validate;
        out = out.refine((v: string) => v === "" || fn(v), f.patternMessage ?? "Valor inválido");
      }
      s = out;
      break;
    }
    case "email":
      s = z.string().trim().toLowerCase().email("Correo inválido");
      break;
    case "number": {
      let n = z.coerce.number({ error: "Debe ser un número" }).int("Debe ser entero");
      if (f.min !== undefined) n = n.min(f.min, `Mínimo ${f.min}`);
      if (f.max !== undefined) n = n.max(f.max, `Máximo ${f.max}`);
      s = n;
      break;
    }
    case "date":
      s = z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
        .transform(dateOnlyToUtcNoon);
      break;
    case "time":
      s = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM)");
      break;
    case "color":
      s = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido");
      break;
    case "boolean":
      // Los checkboxes no envían nada cuando están desmarcados
      return z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());
    case "select": {
      const values = (f.options ?? []).map((o) => o.value);
      s = z.string().refine((v) => values.includes(v), "Opción inválida");
      break;
    }
    case "multiselect": {
      const values = (f.options ?? []).map((o) => o.value);
      const arr = z.array(z.string().refine((v) => values.includes(v), "Opción inválida"));
      return z.preprocess((v) => (v === undefined || v === "" ? [] : Array.isArray(v) ? v : [v]), f.required ? arr.min(1, "Selecciona al menos una opción") : arr);
    }
    case "relation":
      s = z.string().min(1).max(64);
      break;
  }
  if (f.required) return z.preprocess(emptyToUndefined, s);
  return z.preprocess(emptyToUndefined, s.optional());
}

export function buildCatalogSchema(fields: FieldDef[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) shape[f.name] = fieldSchema(f);
  return z.object(shape);
}

/** Convierte FormData en objeto plano; los multiselect se agrupan en arreglos. */
export function formDataToObject(formData: FormData, fields: FieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.type === "multiselect") out[f.name] = formData.getAll(f.name).map(String);
    else {
      const v = formData.get(f.name);
      out[f.name] = v === null ? undefined : typeof v === "string" ? v : undefined;
    }
  }
  return out;
}

/** Errores de Zod → { campo: mensaje } */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    // Zod 4 ya no expone `received`; el mensaje por omisión de un campo ausente termina en «received undefined»
    const missing = issue.code === "invalid_type" && /received undefined$/.test(issue.message);
    if (!out[key]) out[key] = missing ? "Campo obligatorio" : issue.message;
  }
  return out;
}
