"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { prisma } from "@/lib/db";
import { isPermissionKey } from "@/lib/rbac/permissions";

/** Guarda la matriz completa de permisos. El superadministrador conserva siempre todos los permisos. */
export async function saveRoleMatrixAction(formData: FormData) {
  const actor = await requirePermission("roles.manage");
  await requireRecentAuth(actor);
  const [roles, permissions] = await Promise.all([
    prisma.role.findMany({ include: { permissions: { include: { permission: true } } } }),
    prisma.permission.findMany(),
  ]);
  const permByKey = new Map(permissions.map((p) => [p.key, p.id]));

  await prisma.$transaction(async (tx) => {
    for (const role of roles) {
      if (role.key === "SUPERADMIN") continue;
      const requested = formData
        .getAll(`perm:${role.id}`)
        .map(String)
        .filter(isPermissionKey)
        .sort();
      const current = role.permissions.map((rp) => rp.permission.key).sort();
      const idleRaw = Number(formData.get(`idle:${role.id}`));
      const idle = Number.isInteger(idleRaw) && idleRaw >= 5 && idleRaw <= 720 ? idleRaw : role.idleTimeoutMinutes;
      const permsChanged = requested.join() !== current.join();
      if (!permsChanged && idle === role.idleTimeoutMinutes) continue;

      if (permsChanged) {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        await tx.rolePermission.createMany({
          data: requested.map((k) => ({ roleId: role.id, permissionId: permByKey.get(k)! })).filter((x) => x.permissionId),
        });
      }
      if (idle !== role.idleTimeoutMinutes) await tx.role.update({ where: { id: role.id }, data: { idleTimeoutMinutes: idle } });
      await writeAudit(
        {
          userId: actor.id,
          action: "PERMISSIONS_UPDATE",
          entityType: "Role",
          entityId: role.id,
          before: { permissions: current, idleTimeoutMinutes: role.idleTimeoutMinutes },
          after: { permissions: requested, idleTimeoutMinutes: idle },
        },
        tx,
      );
    }
  });
  revalidatePath("/admin/roles");
  redirect("/admin/roles?guardado=1");
}
