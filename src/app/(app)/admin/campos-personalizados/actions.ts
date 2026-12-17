"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { failure, type ActionResult } from "../../caseta/action-utils";
import { CustomFieldAdminError, deactivateDefinition, saveBinding, saveDefinition } from "@/lib/custom-fields/admin";

const PATH = "/admin/campos-personalizados";

async function run<T extends object>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const r = await fn();
    revalidatePath(PATH);
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join(" ") };
    if (e instanceof CustomFieldAdminError) return { ok: false, error: e.message };
    return failure(e);
  }
}

/** Crear o editar la definición de un campo (solo superadministrador). */
export async function saveDefinitionAction(input: unknown) {
  return run(async () => {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    const d = await saveDefinition(user, input);
    return { id: d.id };
  });
}

export async function deactivateDefinitionAction(definitionId: string) {
  return run(async () => {
    const user = await requirePermission("config.build");
    await requireRecentAuth(user);
    await deactivateDefinition(user, String(definitionId));
    return {};
  });
}

/** Dónde se pide el campo y si es obligatorio (config.manage en sus sitios). */
export async function saveBindingAction(input: unknown) {
  return run(async () => {
    const user = await requirePermission("config.manage");
    await requireRecentAuth(user);
    return saveBinding(user, input);
  });
}
