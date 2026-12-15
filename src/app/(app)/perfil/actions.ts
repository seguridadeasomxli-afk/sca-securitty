"use server";
import { writeAudit } from "@/lib/audit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { revokeUserSessions } from "@/lib/auth/sessions";
import { requirePermission } from "@/lib/auth/session";
import { fieldErrors } from "@/lib/catalogs/schema";
import { prisma } from "@/lib/db";
import { changePasswordSchema } from "@/lib/validation/users";

export interface PasswordState {
  ok?: boolean;
  message?: string;
  errors?: Record<string, string>;
}

export async function changePasswordAction(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  const user = await requirePermission();
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: "Revisa los campos marcados.", errors: fieldErrors(parsed.error) };
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!(await verifyPassword(record.passwordHash, parsed.data.currentPassword))) {
    return { message: "La contraseña actual es incorrecta.", errors: { currentPassword: "Incorrecta" } };
  }
  const issue = await checkNewPassword(parsed.data.newPassword, { username: record.username, email: record.email, name: record.name });
  if (issue) return { message: "Revisa los campos marcados.", errors: { newPassword: issue } };
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(parsed.data.newPassword), passwordChangedAt: new Date() },
    });
    await writeAudit({ userId: user.id, action: "PASSWORD_CHANGE", entityType: "User", entityId: user.id }, tx);
  });
  // SEC-006: cierra las demás sesiones (un atacante con la contraseña anterior queda fuera)
  const closed = await revokeUserSessions(user.id, "password_change", user.sid);
  return { ok: true, message: closed ? `Contraseña actualizada. Se cerraron ${closed} sesiones en otros equipos.` : "Contraseña actualizada." };
}
