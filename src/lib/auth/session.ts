import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { auth } from "./auth";
import { loadUser, type CurrentUser } from "./load-user";

export type { CurrentUser } from "./load-user";
export { loadUser } from "./load-user";

export class ForbiddenError extends Error {
  constructor(message = "No tienes permiso para realizar esta acción.") {
    super(message);
    this.name = "ForbiddenError";
  }
}

/**
 * Usuario actual cargado desde BD en cada petición (D-007): permisos y alcance
 * siempre vigentes aunque el JWT siga activo.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;
  return loadUser(session.user.id, session.user.idleMinutes);
});

export function can(user: CurrentUser | null, permission: PermissionKey): boolean {
  return !!user && user.permissions.has(permission);
}

/** Para páginas: redirige a login o a "sin acceso". */
export async function requirePagePermission(permission?: PermissionKey): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (permission && !user.permissions.has(permission)) redirect("/sin-acceso");
  return user;
}

/** Para Server Actions y route handlers: lanza ForbiddenError. */
export async function requirePermission(permission?: PermissionKey): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new ForbiddenError("Tu sesión expiró. Inicia sesión de nuevo.");
  if (permission && !user.permissions.has(permission)) throw new ForbiddenError();
  return user;
}
