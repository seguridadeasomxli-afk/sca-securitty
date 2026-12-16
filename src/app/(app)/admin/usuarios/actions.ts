"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ForbiddenError, requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { adminUserAction, saveUser } from "@/lib/users/service";

export interface UserFormState {
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string | boolean | string[]>;
  attempt: number;
}

export async function saveUserAction(id: string | null, prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const raw = {
    name: formData.get("name") ?? "",
    username: formData.get("username") ?? "",
    email: formData.get("email") ?? "",
    roleId: formData.get("roleId") ?? "",
    employeeId: formData.get("employeeId") ?? "",
    active: formData.get("active") ?? "",
    password: formData.get("password") ?? "",
    siteIds: formData.getAll("siteIds").map(String),
    checkpointIds: formData.getAll("checkpointIds").map(String),
  };
  const values = {
    name: String(raw.name),
    username: String(raw.username),
    email: String(raw.email),
    roleId: String(raw.roleId),
    employeeId: String(raw.employeeId),
    active: raw.active === "on",
    siteIds: raw.siteIds,
    checkpointIds: raw.checkpointIds,
  };
  try {
    const actor = await requirePermission("users.manage");
    await requireRecentAuth(actor); // redirect(): el catch lo relanza
    const result = await saveUser(actor, id, raw);
    if (!result.ok) return { message: result.message, errors: result.errors, values, attempt: prev.attempt + 1 };
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: e.message, values, attempt: prev.attempt + 1 };
    throw e;
  }
  revalidatePath("/admin/usuarios");
  redirect("/admin/usuarios?guardado=1");
}

export async function userOpAction(id: string, op: "unlock" | "reset2fa" | "deactivate" | "signout" | "resetpin") {
  const actor = await requirePermission("users.manage");
  await requireRecentAuth(actor);
  try {
    await adminUserAction(actor, id, op);
  } catch (e) {
    if (e instanceof ForbiddenError) redirect(`/admin/usuarios/${id}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  revalidatePath("/admin/usuarios");
  redirect(op === "deactivate" ? "/admin/usuarios?baja=1" : `/admin/usuarios/${id}?hecho=${op}`);
}
