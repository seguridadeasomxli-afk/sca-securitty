import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";

// Evidencias de prueba en un directorio temporal
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR ??= mkdtempSync(path.join(tmpdir(), "sca-evid-"));
process.env.AUTH_SECRET ??= "test-secret";

/** PNG de 1×1 válido para evidencias. */
export const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export async function loadUser(username: string): Promise<CurrentUser> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { username },
    include: { role: { include: { permissions: { include: { permission: true } } } }, sites: true, checkpoints: true },
  });
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    username: u.username,
    roleKey: u.role.key,
    roleId: u.role.id,
    roleName: u.role.name,
    idleMinutes: 15,
    totpEnabled: u.totpEnabled,
    mfaPending: false,
    permissions: new Set(u.role.permissions.map((rp) => rp.permission.key as PermissionKey)),
    siteIds: ORG_WIDE_ROLES.has(u.role.key) ? null : u.sites.map((s) => s.siteId),
    checkpointIds: u.checkpoints.map((c) => c.checkpointId),
  };
}

/** Sufijo aleatorio en mayúsculas para placas, económicos y sellos únicos por corrida. */
export function rnd(len = 6): string {
  return Math.random().toString(36).slice(2, 2 + len).toUpperCase().padEnd(len, "X");
}

/** Código TOTP vigente del usuario demo; reinicia su anti-repetición para poder usarlo de nuevo en la prueba. */
export async function demoTotp(username: string): Promise<string> {
  const { currentTotp } = await import("@/lib/auth/totp");
  const { DEMO_TOTP_SECRET } = await import("../../prisma/seed/demo-credentials");
  await prisma.user.update({ where: { username }, data: { totpLastStep: null } });
  return currentTotp(DEMO_TOTP_SECRET);
}
