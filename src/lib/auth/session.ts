import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { auth } from "./auth";
import { loadUser, type CurrentUser } from "./load-user";
import { checkSession } from "./sessions";

export type { CurrentUser } from "./load-user";
export { loadUser } from "./load-user";

import { ForbiddenError } from "./errors";
import { recordStatus } from "@/lib/security/anomalies";
export { ForbiddenError };

/**
 * Usuario actual cargado desde BD en cada petición (D-007): permisos y alcance
 * siempre vigentes aunque el JWT siga activo.
 */
export const getSessionUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  if (!session?.user?.id) return null;
  // SEC-006: el JWT debe apuntar a una sesión del servidor vigente (revocable)
  const s = await checkSession(session.user.sid, session.user.id);
  if (!s) return null;
  const user = await loadUser(session.user.id, session.user.idleMinutes);
  return user ? { ...user, sid: s.id, deviceId: s.deviceId, reauthAt: s.reauthAt } : null;
});

/** Ruta de inscripción obligatoria del segundo factor. */
export const MFA_ENROLL_PATH = "/seguridad/inscripcion";

/**
 * Usuario con acceso completo. Devuelve null si el rol exige segundo factor y aún no lo
 * inscribió (SEC-007): toda API y Server Action queda bloqueada hasta la inscripción.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const user = await getSessionUser();
  return user && !user.mfaPending ? user : null;
});

export function can(user: CurrentUser | null, permission: PermissionKey): boolean {
  return !!user && user.permissions.has(permission);
}

/** Para páginas: redirige a login o a "sin acceso". */
export async function requirePagePermission(permission?: PermissionKey): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mfaPending) redirect(MFA_ENROLL_PATH);
  if (permission && !user.permissions.has(permission)) {
    void recordStatus("forbidden"); // SEC-016: picos de 403
    redirect("/sin-acceso");
  }
  return user;
}

/** Para Server Actions y route handlers: lanza ForbiddenError. */
export async function requirePermission(permission?: PermissionKey): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) {
    void recordStatus("unauthorized");
    throw new ForbiddenError("Tu sesión expiró. Inicia sesión de nuevo.");
  }
  if (user.mfaPending) throw new ForbiddenError("Configura la verificación en dos pasos para continuar.");
  if (permission && !user.permissions.has(permission)) {
    void recordStatus("forbidden");
    throw new ForbiddenError();
  }
  return user;
}

/** Solo para la inscripción del segundo factor y la gestión de la propia cuenta. */
export async function requireSessionUser(): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) throw new ForbiddenError("Tu sesión expiró. Inicia sesión de nuevo.");
  return user;
}
