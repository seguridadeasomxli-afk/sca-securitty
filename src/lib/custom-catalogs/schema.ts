import { z } from "zod";

/** Reglas puras del constructor de catálogos (C6): definición de campos y validación de valores. */
export const KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
export const FIELD_TYPES = ["TEXT", "NUMBER", "DATE", "LIST", "BOOLEAN"] as const;
export type CustomFieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABEL: Record<CustomFieldType, string> = {
  TEXT: "Texto",
  NUMBER: "Número",
  DATE: "Fecha",
  LIST: "Lista (otro catálogo)",
  BOOLEAN: "Sí / No",
};

/**
 * Las expresiones las define el superadministrador: se limitan a 200 caracteres, sin cuantificadores
 * anidados (`(a+)+`), sin referencias hacia atrás ni lookbehind, para evitar ReDoS.
 */
export function safePattern(p: string): boolean {
  if (p.length > 200 || /\\[1-9]|\(\?<[=!]|\([^)]*[+*}][^)]*\)\s*[+*{]/.test(p)) return false;
  try {
    // eslint-disable-next-line security/detect-non-literal-regexp -- validada arriba (longitud y sin cuantificadores anidados)
    new RegExp(p);
    return true;
  } catch {
    return false;
  }
}

export const validationSchema = z
  .object({
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    maxLength: z.number().int().min(1).max(2000).optional(),
    pattern: z
      .string()
      .max(200)
      .refine(safePattern, "Expresión regular inválida o peligrosa (sin cuantificadores anidados ni referencias).")
      .optional(),
  })
  .strict();
export type FieldValidation = z.infer<typeof validationSchema>;

export const catalogInput = z.object({
  id: z.string().max(40).optional(),
  key: z.string().trim().regex(KEY_RE, "Clave: minúsculas, números y guion bajo (2–40), empieza con letra."),
  name: z.string().trim().min(3, "Nombre: mínimo 3 caracteres.").max(100),
  description: z.string().trim().max(500).default(""),
  scope: z.enum(["GLOBAL", "SITE"]).default("GLOBAL"),
  parentCatalogId: z.string().max(40).nullable().optional(),
});

export const fieldInput = z
  .object({
    id: z.string().max(40).optional(),
    key: z.string().trim().regex(FIELD_KEY_RE, "Clave del campo: minúsculas, números y guion bajo."),
    label: z.string().trim().min(2).max(80),
    type: z.enum(FIELD_TYPES),
    required: z.boolean().default(false),
    validation: validationSchema.nullable().optional(),
    listCatalogKey: z.string().regex(KEY_RE).nullable().optional(),
    sortOrder: z.number().int().min(0).max(100000).default(0),
    personalData: z.boolean().default(false),
  })
  .superRefine((f, ctx) => {
    if (f.type === "LIST" && !f.listCatalogKey) ctx.addIssue({ code: "custom", path: ["listCatalogKey"], message: "Elige el catálogo de la lista." });
    const v = f.validation;
    if (v?.min !== undefined && v?.max !== undefined && v.min > v.max) ctx.addIssue({ code: "custom", path: ["validation"], message: "El mínimo no puede ser mayor al máximo." });
  });
export type FieldInput = z.infer<typeof fieldInput>;

export interface FieldDefLite {
  key: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  validation: FieldValidation | null;
  /** Para LIST: códigos válidos de la lista */
  listCodes?: readonly string[];
}

/** Esquema Zod de `data` a partir de los campos (mismo esquema en formulario, Excel y API). */
export function dataSchema(fields: readonly FieldDefLite[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    const v = f.validation ?? {};
    let s: z.ZodTypeAny;
    switch (f.type) {
      case "NUMBER": {
        let n = z.coerce.number({ error: `${f.label}: debe ser número` }).finite();
        if (v.min !== undefined) n = n.min(v.min, `${f.label}: mínimo ${v.min}`);
        if (v.max !== undefined) n = n.max(v.max, `${f.label}: máximo ${v.max}`);
        s = n;
        break;
      }
      case "DATE":
        s = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${f.label}: fecha AAAA-MM-DD`);
        break;
      case "BOOLEAN":
        s = z.preprocess((x) => x === true || x === "on" || x === "true" || x === "1", z.boolean());
        break;
      case "LIST":
        s = z.string().refine((x) => !f.listCodes || f.listCodes.includes(x), `${f.label}: opción inválida`);
        break;
      default: {
        let t = z.string().trim().max(v.maxLength ?? 500, `${f.label}: máximo ${v.maxLength ?? 500} caracteres`);
        // eslint-disable-next-line security/detect-non-literal-regexp -- solo patrones que pasan safePattern()
        if (v.pattern && safePattern(v.pattern)) t = t.regex(new RegExp(v.pattern), `${f.label}: formato inválido`);
        s = t;
      }
    }
    const empty = (x: unknown) => (x === "" || x === null ? undefined : x);
    shape[f.key] = f.type === "BOOLEAN" ? s : z.preprocess(empty, s.optional());
  }
  const required = fields.filter((f) => f.required && f.type !== "BOOLEAN");
  // claves desconocidas (campos dados de baja) se descartan; obligatorios con mensaje que nombra el campo
  return z.object(shape).superRefine((o, ctx) => {
    for (const f of required) if ((o as Record<string, unknown>)[f.key] === undefined) ctx.addIssue({ code: "custom", path: [f.key], message: `${f.label}: requerido` });
  });
}

export const valueInput = z.object({
  code: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_.-]+$/, "Código: letras, números, punto, guion y guion bajo."),
  label: z.string().trim().min(1).max(120),
  sortOrder: z.coerce.number().int().min(0).max(100000).default(0),
  parentValueId: z.string().max(40).nullable().optional(),
  siteId: z.string().max(40).nullable().optional(),
  active: z.boolean().default(true),
  data: z.record(z.string(), z.unknown()).default({}),
});
