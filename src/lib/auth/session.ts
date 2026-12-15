import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { auth } from "./auth";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  username: string;
  roleKey: string;
  roleName: string;
  idleMinutes: number;
  totpEnabled: boolean;
  permissions: Set<PermissionKey>;
  /** null = todos los sitios (rol de alcance organizacional) */
  siteIds: string[] | null;
  checkpointIds: string[];
}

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

/** Usuario activo por id con permisos y alcance vigentes (también para tareas en segundo plano). */
export async function loadUser(id: string, idleMinutes = 0): Promise<CurrentUser | null> {
  const user = await prisma.user.findFirst({
    where: { id, active: true, deletedAt: null },
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
      sites: true,
      checkpoints: true,
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    roleKey: user.role.key,
    roleName: user.role.name,
    idleMinutes,
    totpEnabled: user.totpEnabled,
    permissions: new Set(user.role.permissions.map((rp) => rp.permission.key as PermissionKey)),
    siteIds: ORG_WIDE_ROLES.has(user.role.key) ? null : user.sites.map((s) => s.siteId),
    checkpointIds: user.checkpoints.map((c) => c.checkpointId),
  };
}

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
