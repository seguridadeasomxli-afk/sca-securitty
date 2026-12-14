import { z } from "zod";
import { EMPLOYEE_NUMBER_REGEX, PHONE_REGEX } from "@/lib/validation/identifiers";

/** Columnas de la plantilla de importación (orden fijo). */
export const EMPLOYEE_IMPORT_COLUMNS = [
  "Número de empleado",
  "Nombre completo",
  "Puesto",
  "Departamento",
  "Clave de sitio",
  "Código QR gafete",
  "Nivel de acceso",
  "Correo",
  "Teléfono",
  "Estatus",
] as const;

export const MAX_IMPORT_ROWS = 5000;

const opt = (s: z.ZodString) => z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : String(v).trim()), s.optional());

const rowSchema = z.object({
  employeeNumber: z.string().trim().toUpperCase().regex(EMPLOYEE_NUMBER_REGEX, "Número de empleado inválido"),
  fullName: z.string().trim().min(3, "Nombre obligatorio").max(150),
  position: opt(z.string().max(100)),
  department: opt(z.string().max(100)),
  siteCode: z.string().trim().toUpperCase().min(1, "Clave de sitio obligatoria"),
  badgeCode: z.string().trim().min(3, "Código de gafete obligatorio").max(64),
  accessLevel: opt(z.string().max(120)),
  email: opt(z.string().email("Correo inválido")),
  phone: opt(z.string().regex(PHONE_REGEX, "Teléfono inválido")),
  status: z.preprocess(
    (v) => (v === undefined || v === null || String(v).trim() === "" ? "ACTIVO" : String(v).trim().toUpperCase()),
    z.enum(["ACTIVO", "BAJA"], { message: "Estatus debe ser Activo o Baja" }),
  ),
});

export interface ImportLookups {
  /** clave de sitio → id (solo sitios en el alcance del usuario) */
  sites: Map<string, string>;
  /** nombre de nivel (minúsculas) → id */
  accessLevels: Map<string, string>;
}

export interface ParsedEmployee {
  row: number;
  employeeNumber: string;
  fullName: string;
  position: string | null;
  department: string | null;
  siteId: string;
  badgeCode: string;
  accessLevelId: string | null;
  email: string | null;
  phone: string | null;
  status: "ACTIVE" | "TERMINATED";
}

export interface ImportError {
  row: number;
  message: string;
}

const cell = (v: unknown): unknown => {
  if (v && typeof v === "object" && "text" in v) return (v as { text: unknown }).text; // hipervínculos / rich text
  if (v && typeof v === "object" && "result" in v) return (v as { result: unknown }).result; // fórmulas
  return v === null || v === undefined ? "" : typeof v === "number" ? String(v) : v;
};

/**
 * Valida filas (sin encabezado). `rows[i]` corresponde a la fila i+2 de Excel.
 * Detecta duplicados dentro del archivo por número de empleado y por gafete.
 */
export function parseEmployeeRows(rows: unknown[][], lookups: ImportLookups): { valid: ParsedEmployee[]; errors: ImportError[] } {
  const valid: ParsedEmployee[] = [];
  const errors: ImportError[] = [];
  const seenNumbers = new Map<string, number>();
  const seenBadges = new Map<string, number>();

  rows.forEach((raw, i) => {
    const row = i + 2;
    const values = raw.map(cell);
    if (values.every((v) => String(v).trim() === "")) return; // fila vacía
    const parsed = rowSchema.safeParse({
      employeeNumber: values[0],
      fullName: values[1],
      position: values[2],
      department: values[3],
      siteCode: values[4],
      badgeCode: values[5],
      accessLevel: values[6],
      email: values[7],
      phone: values[8],
      status: values[9],
    });
    if (!parsed.success) {
      errors.push({ row, message: parsed.error.issues.map((x) => x.message).join("; ") });
      return;
    }
    const v = parsed.data;
    const siteId = lookups.sites.get(v.siteCode);
    if (!siteId) {
      errors.push({ row, message: `Sitio "${v.siteCode}" no existe o no está en tu alcance` });
      return;
    }
    let accessLevelId: string | null = null;
    if (v.accessLevel) {
      accessLevelId = lookups.accessLevels.get(v.accessLevel.toLowerCase()) ?? null;
      if (!accessLevelId) {
        errors.push({ row, message: `Nivel de acceso "${v.accessLevel}" no existe` });
        return;
      }
    }
    const dupNumber = seenNumbers.get(v.employeeNumber);
    if (dupNumber) {
      errors.push({ row, message: `Número de empleado repetido (también en fila ${dupNumber})` });
      return;
    }
    const dupBadge = seenBadges.get(v.badgeCode);
    if (dupBadge) {
      errors.push({ row, message: `Código de gafete repetido (también en fila ${dupBadge})` });
      return;
    }
    seenNumbers.set(v.employeeNumber, row);
    seenBadges.set(v.badgeCode, row);
    valid.push({
      row,
      employeeNumber: v.employeeNumber,
      fullName: v.fullName,
      position: v.position ?? null,
      department: v.department ?? null,
      siteId,
      badgeCode: v.badgeCode,
      accessLevelId,
      email: v.email?.toLowerCase() ?? null,
      phone: v.phone ?? null,
      status: v.status === "BAJA" ? "TERMINATED" : "ACTIVE",
    });
  });
  return { valid, errors };
}
