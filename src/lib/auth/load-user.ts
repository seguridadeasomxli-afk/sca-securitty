import "server-only";
import { prisma } from "@/lib/db";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";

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
