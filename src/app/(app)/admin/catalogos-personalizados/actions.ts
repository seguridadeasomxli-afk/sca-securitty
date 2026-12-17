"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { failure, type ActionResult } from "../../caseta/action-utils";
import { CustomCatalogError, deactivateCustomField, saveCustomCatalog, saveCustomField, saveCustomValue } from "@/lib/custom-catalogs/service";

const PATH = "/admin/catalogos-personalizados";
const key = z.string().regex(/^[a-z][a-z0-9_]{1,39}$/);
const id = z.string().max(40).regex(/^[A-Za-z0-9_-]+$/);

async function run<T extends object>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const r = await fn();
    revalidatePath(PATH);
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(" ") };
    if (e instanceof CustomCatalogError) return { ok: false, error: e.message };
    return failure(e);
  }
}

/** Crear o editar un catálogo (solo superadministrador). */
export async function saveCatalogAction(input: unknown) {
  return run(async () => {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    const c = await saveCustomCatalog(user, input);
    return { key: c.key };
  });
}

/** Crear o editar un campo de un catálogo (solo superadministrador). */
export async function saveFieldAction(catalogKey: string, input: unknown) {
  return run(async () => {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    await saveCustomField(user, key.parse(catalogKey), input);
    return {};
  });
}

export async function deactivateFieldAction(catalogKey: string, fieldId: string) {
  return run(async () => {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    await deactivateCustomField(user, key.parse(catalogKey), id.parse(fieldId));
    return {};
  });
}

/** Crear o editar un valor (config.manage en sus sitios). */
export async function saveValueAction(catalogKey: string, valueId: string | null, input: unknown) {
  return run(async () => {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    await saveCustomValue(user, key.parse(catalogKey), valueId ? id.parse(valueId) : null, input);
    return {};
  });
}
