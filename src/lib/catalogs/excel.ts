import "server-only";
import ExcelJS from "exceljs";
import type { CurrentUser } from "@/lib/auth/session";
import type { CatalogDef, FieldDef } from "./types";
import { listAllForExport, loadRelationOptions } from "./service";

/**
 * Excel genérico de catálogos (C5): exportar, plantilla e importación fila por fila con el mismo
 * esquema Zod del formulario. Columnas = campos del catálogo; listas por etiqueta o valor,
 * relaciones por su etiqueta, sí/no para casillas.
 */
export const MAX_CATALOG_IMPORT_ROWS = 2000;
export const EXCEL_TYPES: ReadonlySet<FieldDef["type"]> = new Set(["text", "textarea", "email", "number", "date", "time", "boolean", "color", "select", "relation"]);

export function excelFields(def: CatalogDef): FieldDef[] {
  return def.fields.filter((f) => EXCEL_TYPES.has(f.type));
}

function cellOut(f: FieldDef, v: unknown, rel: Record<string, { value: string; label: string }[]>): string | number {
  if (v === null || v === undefined) return "";
  if (f.type === "boolean") return v ? "Sí" : "No";
  if (f.type === "select") return f.options?.find((o) => o.value === v)?.label ?? String(v);
  if (f.type === "relation") return rel[f.name]?.find((o) => o.value === v)?.label ?? String(v);
  if (f.type === "date" && v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return v;
  return String(v);
}

async function workbook(def: CatalogDef, user: CurrentUser, withRows: boolean): Promise<Buffer> {
  const fields = excelFields(def);
  const rel = await loadRelationOptions(def, user);
  const wb = new ExcelJS.Workbook();
  wb.creator = "SCA";
  const ws = wb.addWorksheet(def.title.slice(0, 31));
  ws.addRow([...fields.map((f) => f.label), "Id (no editar)"]).font = { bold: true };
  if (withRows) {
    for (const r of await listAllForExport(def, user)) ws.addRow([...fields.map((f) => cellOut(f, r[f.name], rel)), String(r.id)]);
  }
  ws.columns.forEach((c) => (c.width = 24));
  const help = wb.addWorksheet("Instrucciones");
  help.addRow(["Campo", "Obligatorio", "Valores aceptados"]).font = { bold: true };
  for (const f of fields) {
    const values =
      f.type === "boolean" ? "Sí / No" : f.type === "select" ? (f.options ?? []).map((o) => o.label).join(", ") : f.type === "relation" ? (rel[f.name] ?? []).slice(0, 50).map((o) => o.label).join(", ") : f.type === "date" ? "AAAA-MM-DD" : f.type === "number" ? "Número entero" : "Texto";
    help.addRow([f.label, f.required ? "Sí" : "No", values]);
  }
  help.addRow([]);
  help.addRow(["Con Id se actualiza ese registro; sin Id se busca por clave (o nombre) y, si no existe, se da de alta. No hay borrado: usa el campo Activo."]);
  help.columns.forEach((c) => (c.width = 40));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const catalogXlsx = (def: CatalogDef, user: CurrentUser) => workbook(def, user, true);
export const catalogTemplateXlsx = (def: CatalogDef, user: CurrentUser) => workbook(def, user, false);

export interface SheetRow {
  row: number;
  id: string | null;
  raw: Record<string, unknown>;
}

/** Lee el libro y convierte cada fila a valores de formulario (sin validar todavía). */
export async function readCatalogSheet(def: CatalogDef, user: CurrentUser, buf: Buffer): Promise<{ rows: SheetRow[] } | { error: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    return { error: "No se pudo leer el archivo. Usa la plantilla del catálogo." };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { error: "El archivo no tiene hojas." };
  const fields = excelFields(def);
  const header = (ws.getRow(1).values as unknown[]).slice(1).map((v) => String(v ?? "").trim());
  const col = new Map(header.map((h, i) => [h, i + 1]));
  const missing = fields.filter((f) => f.required && !col.has(f.label));
  if (missing.length) return { error: `Faltan columnas: ${missing.map((f) => f.label).join(", ")}.` };
  const rel = await loadRelationOptions(def, user);
  const rows: SheetRow[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n === 1) return;
    const raw: Record<string, unknown> = {};
    for (const f of fields) {
      const c = col.get(f.label);
      if (!c) continue;
      let v: unknown = r.getCell(c).value;
      if (v && typeof v === "object" && "text" in (v as object)) v = (v as { text: unknown }).text;
      if (v instanceof Date) v = v.toISOString().slice(0, 10);
      const s = v === null || v === undefined ? "" : String(v).trim();
      if (f.type === "boolean") raw[f.name] = /^(s[ií]|si|true|1|x)$/i.test(s);
      else if (f.type === "select") raw[f.name] = f.options?.find((o) => o.label.toLowerCase() === s.toLowerCase() || o.value === s)?.value ?? s;
      else if (f.type === "relation") raw[f.name] = s ? (rel[f.name]?.find((o) => o.label.toLowerCase() === s.toLowerCase() || o.value === s)?.value ?? `?${s}`) : "";
      else raw[f.name] = s;
    }
    const idCell = col.get("Id (no editar)");
    const id = idCell ? String(r.getCell(idCell).value ?? "").trim() || null : null;
    if (Object.values(raw).some((v) => v !== "" && v !== false)) rows.push({ row: n, id, raw });
  });
  return { rows };
}
