"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ForbiddenError, requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { getCatalog } from "@/lib/catalogs/definitions";
import { formDataToObject } from "@/lib/catalogs/schema";
import { deactivateCatalogRecord, saveCatalogRecord } from "@/lib/catalogs/service";
import type { FormValues } from "@/lib/catalogs/present";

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
