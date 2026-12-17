"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ForbiddenError, requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { getCatalog } from "@/lib/catalogs/definitions";
import { formDataToObject } from "@/lib/catalogs/schema";
import { deactivateCatalogRecord, saveCatalogRecord } from "@/lib/catalogs/service";
import type { FormValues } from "@/lib/catalogs/present";
import { importCatalogRows, type ImportRowResult } from "@/lib/catalogs/service";
import { MAX_CATALOG_IMPORT_ROWS, readCatalogSheet } from "@/lib/catalogs/excel";
import { saveRestriction } from "@/lib/catalogs/restrictions";
import { failure, type ActionResult } from "../caseta/action-utils";

/** Altas/bajas en la lista restringida exigen identidad reciente (SEC-021). */
const RESTRICTED_LIST = "lista-restringida";

export interface CatalogFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: FormValues;
  attempt: number;
}

export async function saveCatalogAction(
  catalogKey: string,
  id: string | null,
  prev: CatalogFormState,
  formData: FormData,
): Promise<CatalogFormState> {
  const def = getCatalog(catalogKey);
  if (!def) return { message: "Catálogo no encontrado.", attempt: prev.attempt + 1 };
  const raw = formDataToObject(formData, def.fields);
  const values: FormValues = Object.fromEntries(
    def.fields.map((f) => [
      f.name,
      f.type === "boolean" ? raw[f.name] === "on" : f.type === "multiselect" ? ((raw[f.name] as string[]) ?? []) : String(raw[f.name] ?? ""),
    ]),
  );
  let result;
  try {
    const user = await requirePermission(def.managePermission);
    if (def.key === RESTRICTED_LIST) await requireRecentAuth(user);
    result = await saveCatalogRecord(def, user, id, raw);
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: e.message, values, attempt: prev.attempt + 1 };
    throw e;
  }
  if (!result.ok) return { message: result.message, errors: result.errors, values, attempt: prev.attempt + 1 };
  revalidatePath(`/catalogos/${catalogKey}`);
  redirect(`/catalogos/${catalogKey}?guardado=1`);
}

export async function deleteCatalogAction(catalogKey: string, id: string): Promise<void> {
  const def = getCatalog(catalogKey);
  if (!def) redirect("/catalogos");
  const user = await requirePermission(def.managePermission);
  if (def.key === RESTRICTED_LIST) await requireRecentAuth(user);
  const result = await deactivateCatalogRecord(def, user, id);
  revalidatePath(`/catalogos/${catalogKey}`);
  redirect(`/catalogos/${catalogKey}?${result.ok ? "baja=1" : `error=${encodeURIComponent(result.message)}`}`);
}

export interface CatalogImportState {
  message?: string;
  ok?: boolean;
  applied?: boolean;
  results?: ImportRowResult[];
  created?: number;
  updated?: number;
}

const MAX_XLSX = 5 * 1024 * 1024;

/** Importación Excel genérica (C5): "preview" valida y muestra; "apply" valida otra vez y aplica en una transacción. */
export async function importCatalogAction(catalogKey: string, _prev: CatalogImportState, formData: FormData): Promise<CatalogImportState> {
  const def = getCatalog(catalogKey);
  if (!def?.excel) return { message: "Este catálogo no admite importación." };
  let user;
  try {
    user = await requirePermission(def.managePermission);
    await requireRecentAuth(user);
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: e.message };
    throw e;
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { message: "Selecciona un archivo .xlsx." };
  if (file.size > MAX_XLSX) return { message: "El archivo excede 5 MB." };
  const buf = Buffer.from(await file.arrayBuffer());
  if (!(buf[0] === 0x50 && buf[1] === 0x4b)) return { message: "El archivo no es un Excel (.xlsx) válido." };
  const sheet = await readCatalogSheet(def, user, buf);
  if ("error" in sheet) return { message: sheet.error };
  if (sheet.rows.length === 0) return { message: "El archivo no contiene filas de datos." };
  if (sheet.rows.length > MAX_CATALOG_IMPORT_ROWS) return { message: `Máximo ${MAX_CATALOG_IMPORT_ROWS} filas por archivo.` };
  try {
    const apply = formData.get("mode") === "apply";
    const r = await importCatalogRows(def, user, sheet.rows, apply);
    const errors = r.results.filter((x) => x.action === "error").length;
    if (r.applied) revalidatePath(`/catalogos/${catalogKey}`);
    return {
      ok: errors === 0,
      applied: r.applied,
      results: r.results,
      created: r.created,
      updated: r.updated,
      message: r.applied
        ? `Importación completa: ${r.created} altas y ${r.updated} actualizaciones.`
        : errors
          ? `${errors} fila(s) con error. No se importó nada; corrige el archivo.`
          : `Vista previa: ${r.created} altas y ${r.updated} actualizaciones. Confirma para aplicar.`,
    };
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: e.message };
    throw e;
  }
}

/** Disponibilidad de valores por sitio o caseta (C5). */
export async function saveRestrictionAction(input: unknown): Promise<ActionResult<{ message: string }>> {
  try {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    const r = await saveRestriction(user, input);
    revalidatePath("/catalogos");
    return { ok: true, message: r.changed ? "Disponibilidad guardada. Las casetas se actualizan en segundos." : "Sin cambios." };
  } catch (e) {
    if (e instanceof Error && e.name === "ZodError") return { ok: false, error: "Datos inválidos (revisa el motivo: mínimo 5 caracteres)." };
    return failure(e);
  }
}
