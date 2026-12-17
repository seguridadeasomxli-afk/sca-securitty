import "server-only";
import { prisma } from "@/lib/db";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import { mfaRequiredForRole } from "./mfa-policy";

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  username: string;
  roleKey: string;
  roleId: string;
  roleName: string;
  idleMinutes: number;
  totpEnabled: boolean;
  /** El rol exige segundo factor y aún no hay TOTP ni passkey: solo puede inscribirse (SEC-007). */
  mfaPending: boolean;
  permissions: Set<PermissionKey>;
  /** null = todos los sitios (rol de alcance organizacional) */
  siteIds: string[] | null;
  checkpointIds: string[];
  /** Id de la sesión del servidor de la petición actual (no existe en tareas de fondo). */
  sid?: string;
  /** Tableta registrada de la sesión actual (SEC-005), si la hay. */
  deviceId?: string | null;
  /** Última confirmación de identidad de la sesión (SEC-021). */
  reauthAt?: Date | null;
}

/** Usuario activo por id con permisos y alcance vigentes (también para tareas en segundo plano). */
export async function loadUser(id: string, idleMinutes = 0): Promise<CurrentUser | null> {
  const user = await prisma.user.findFirst({
    where: { id, active: true, deletedAt: null },
    include: {
      role: { include: { permissions: { include: { permission: true } } } },
      sites: true,
      checkpoints: true,
      _count: { select: { webauthnCredentials: true } },
    },
  });
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    roleKey: user.role.key,
    roleId: user.role.id,
    roleName: user.role.name,
    idleMinutes,
    totpEnabled: user.totpEnabled,
    mfaPending: mfaRequiredForRole(user.role.key) && !(user.totpEnabled && user.totpSecret) && user._count.webauthnCredentials === 0,
    permissions: new Set(user.role.permissions.map((rp) => rp.permission.key as PermissionKey)),
    siteIds: ORG_WIDE_ROLES.has(user.role.key) ? null : user.sites.map((s) => s.siteId),
    checkpointIds: user.checkpoints.map((c) => c.checkpointId),
  };
}
