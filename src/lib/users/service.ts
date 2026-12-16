import "server-only";
import { uniqueViolationTarget } from "@/lib/db-errors";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { diff } from "@/lib/audit-core";
import { hashPassword } from "@/lib/auth/password";
import { ForbiddenError } from "@/lib/auth/errors";
import type { CurrentUser } from "@/lib/auth/session";
import { fieldErrors } from "@/lib/catalogs/schema";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import { userInputSchema } from "@/lib/validation/users";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { clearFailures } from "@/lib/rate-limit";
import { revokeUserSessions, type RevokeReason } from "@/lib/auth/sessions";
import { raiseSecurityAlert } from "@/lib/security/alerts";

export type UserSaveResult = { ok: true; id: string } | { ok: false; message: string; errors?: Record<string, string> };

const SAFE_SELECT = {
  id: true,
  name: true,
  username: true,
  email: true,
  roleId: true,
  employeeId: true,
  active: true,
} as const;

export async function saveUser(actor: CurrentUser, id: string | null, raw: Record<string, unknown>): Promise<UserSaveResult> {
  if (!actor.permissions.has("users.manage")) throw new ForbiddenError();
  const parsed = userInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  const v = parsed.data;

  if (!id && !v.password) return { ok: false, message: "Revisa los campos marcados.", errors: { password: "La contraseña inicial es obligatoria" } };
  if (v.password) {
    const issue = await checkNewPassword(v.password, { username: v.username, email: v.email, name: v.name });
    if (issue) return { ok: false, message: "Revisa los campos marcados.", errors: { password: issue } };
  }

  const role = await prisma.role.findUnique({ where: { id: v.roleId } });
  if (!role) return { ok: false, message: "Rol inválido.", errors: { roleId: "Rol inválido" } };
  if (role.key === "SUPERADMIN" && actor.roleKey !== "SUPERADMIN") {
    throw new ForbiddenError("Solo un superadministrador puede asignar ese rol.");
  }
  if (id === actor.id && (!v.active || v.roleId !== (await prisma.user.findUnique({ where: { id } }))?.roleId)) {
    return { ok: false, message: "No puedes cambiar tu propio rol ni desactivar tu propia cuenta." };
  }

  // Alcance: los roles organizacionales no requieren sitios; los demás sí
  const siteIds = ORG_WIDE_ROLES.has(role.key) ? [] : v.siteIds;
  if (!ORG_WIDE_ROLES.has(role.key) && siteIds.length === 0) {
    return { ok: false, message: "Revisa los campos marcados.", errors: { siteIds: "Asigna al menos un sitio" } };
  }
  if (actor.siteIds !== null && siteIds.some((s) => !actor.siteIds!.includes(s))) {
    throw new ForbiddenError("No puedes asignar sitios fuera de tu alcance.");
  }
  // Un administrador con sitios limitados no puede crear cuentas de alcance organizacional
  // ni editar usuarios de otros sitios (escalamiento de privilegios / IDOR)
  if (actor.siteIds !== null && ORG_WIDE_ROLES.has(role.key)) throw new ForbiddenError("No puedes asignar un rol de alcance organizacional.");
  if (id && actor.siteIds !== null) {
    const inScope = await prisma.user.count({ where: { id, sites: { some: { siteId: { in: actor.siteIds } } } } });
    if (!inScope) throw new ForbiddenError("El usuario no existe o está fuera de tu alcance.");
  }
  const checkpoints = v.checkpointIds.length
    ? await prisma.checkpoint.findMany({ where: { id: { in: v.checkpointIds } }, select: { id: true, siteId: true } })
    : [];
  if (checkpoints.some((c) => !siteIds.includes(c.siteId) && !ORG_WIDE_ROLES.has(role.key))) {
    return { ok: false, message: "Revisa los campos marcados.", errors: { checkpointIds: "Las casetas deben pertenecer a los sitios asignados" } };
  }
  if (role.key === "GUARD" && checkpoints.length === 0) {
    return { ok: false, message: "Revisa los campos marcados.", errors: { checkpointIds: "Un oficial de caseta necesita al menos una caseta asignada" } };
  }

  const base = {
    name: v.name,
    username: v.username,
    email: v.email,
    roleId: v.roleId,
    employeeId: v.employeeId ?? null,
    active: v.active,
  };

  let revoke: RevokeReason | null = null;
  let roleChanged = false;
  try {
    const userId = await prisma.$transaction(async (tx) => {
      if (id) {
        const before = await tx.user.findFirst({
          where: { id, deletedAt: null },
          select: { ...SAFE_SELECT, sites: { select: { siteId: true } }, checkpoints: { select: { checkpointId: true } } },
        });
        if (!before) throw new ForbiddenError("El usuario no existe.");
        await tx.user.update({
          where: { id },
          data: {
            ...base,
            ...(v.password ? { passwordHash: await hashPassword(v.password), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null } : {}),
            sites: { deleteMany: {}, create: siteIds.map((siteId) => ({ siteId })) },
            checkpoints: { deleteMany: {}, create: checkpoints.map((c) => ({ checkpointId: c.id })) },
          },
        });
        const beforeFlat = { ...before, sites: before.sites.map((s) => s.siteId).sort(), checkpoints: before.checkpoints.map((c) => c.checkpointId).sort() };
        const afterFlat = { ...base, id, sites: [...siteIds].sort(), checkpoints: checkpoints.map((c) => c.id).sort() };
        const changes = diff(beforeFlat, afterFlat);
        if (v.password) changes.after.password = "[REDACTADO]";
        await writeAudit({ userId: actor.id, action: "UPDATE", entityType: "User", entityId: id, ...changes }, tx);
        revoke = v.password ? "password_change" : before.roleId !== v.roleId ? "role_change" : before.active && !v.active ? "deactivated" : null;
        roleChanged = before.roleId !== v.roleId;
        return id;
      }
      const created = await tx.user.create({
        data: {
          ...base,
          passwordHash: await hashPassword(v.password!),
          passwordChangedAt: new Date(),
          sites: { create: siteIds.map((siteId) => ({ siteId })) },
          checkpoints: { create: checkpoints.map((c) => ({ checkpointId: c.id })) },
        },
        select: SAFE_SELECT,
      });
      await writeAudit(
        { userId: actor.id, action: "CREATE", entityType: "User", entityId: created.id, after: { ...created, sites: siteIds, checkpoints: checkpoints.map((c) => c.id) } },
        tx,
      );
      return created.id;
    });
    // SEC-006: contraseña, rol o baja cambian → se cierran sus sesiones (nuevo id al volver a entrar)
    if (id && revoke) await revokeUserSessions(id, revoke);
    if (id && roleChanged) {
      await raiseSecurityAlert({
        type: "PRIVILEGE_CHANGE",
        severity: "MEDIUM",
        title: `Cambio de rol del usuario ${v.username} a ${role.name}`,
        details: { userId: id, by: actor.username, role: role.key },
        dedupeKey: `role:${id}:${Date.now()}`,
      });
    }
    return { ok: true, id: userId };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const target = uniqueViolationTarget(err) ?? "";
      const field = target.includes("email") ? "email" : target.includes("username") ? "username" : "employeeId";
      return { ok: false, message: "Ya existe un usuario con ese dato.", errors: { [field]: "Ya está en uso" } };
    }
    throw err;
  }
}

export async function adminUserAction(actor: CurrentUser, id: string, op: "unlock" | "reset2fa" | "deactivate" | "signout" | "resetpin") {
  if (!actor.permissions.has("users.manage")) throw new ForbiddenError();
  if (id === actor.id && op === "deactivate") throw new ForbiddenError("No puedes dar de baja tu propia cuenta.");
  // Alcance: un administrador con sitios limitados solo opera usuarios de sus sitios (IDOR)
  const target = await prisma.user.findFirst({
    where: { id, deletedAt: null, ...(actor.siteIds ? { sites: { some: { siteId: { in: actor.siteIds } } } } : {}) },
    select: { id: true },
  });
  if (!target) throw new ForbiddenError("El usuario no existe o está fuera de tu alcance.");
  if (op === "signout") {
    const n = await revokeUserSessions(id, "admin");
    await writeAudit({ userId: actor.id, action: "SESSIONS_REVOKE", entityType: "User", entityId: id, after: { count: n } });
    return;
  }
  const data =
    op === "unlock"
      ? { failedLoginCount: 0, lockedUntil: null, pinFailedCount: 0 }
      : op === "resetpin"
        ? { pinHash: null, pinFailedCount: 0, pinSetAt: null }
      : op === "reset2fa"
        ? { totpEnabled: false, totpSecret: null, totpLastStep: null }
        : { active: false, deletedAt: new Date() };
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data });
    if (op === "reset2fa") {
      // Todos los factores: la persona deberá inscribirse de nuevo al entrar (SEC-007)
      await tx.webAuthnCredential.deleteMany({ where: { userId: id } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: id } });
    }
    await writeAudit(
      { userId: actor.id, action: op === "deactivate" ? "DELETE" : op === "reset2fa" ? "TOTP_DISABLE" : op === "resetpin" ? "PIN_RESET" : "UPDATE", entityType: "User", entityId: id, after: { op } },
      tx,
    );
  });
  if (op === "reset2fa" || op === "deactivate" || op === "resetpin") await revokeUserSessions(id, op === "deactivate" ? "deactivated" : op === "resetpin" ? "pin_reset" : "reset2fa");
  if (op === "reset2fa") {
    await raiseSecurityAlert({
      type: "PRIVILEGE_CHANGE",
      severity: "MEDIUM",
      title: `Se restableció el segundo factor de un usuario`,
      details: { userId: id, by: actor.username },
      dedupeKey: `reset2fa:${id}:${Date.now()}`,
    });
  }
  if (op === "unlock") {
    // El bloqueo progresivo vive en Redis por nombre de usuario y correo (SEC-010)
    const u = await prisma.user.findUnique({ where: { id }, select: { username: true, email: true } });
    if (u) await Promise.all([clearFailures(`login:user:${u.username}`), clearFailures(`login:user:${u.email}`)]);
  }
}
