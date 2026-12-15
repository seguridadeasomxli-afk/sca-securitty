"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { requirePermission } from "@/lib/auth/session";
import { generateTotpSecret, verifyTotp } from "@/lib/auth/totp";
import { fieldErrors } from "@/lib/catalogs/schema";
import { decrypt, encrypt } from "@/lib/crypto";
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
  return { ok: true, message: "Contraseña actualizada." };
}

/** Paso 1: genera un secreto pendiente (aún no activo). */
export async function startTotpSetupAction() {
  const user = await requirePermission();
  await prisma.user.update({ where: { id: user.id }, data: { totpSecret: encrypt(generateTotpSecret()), totpEnabled: false } });
  redirect("/perfil?2fa=configurar");
}

/** Paso 2: confirma con un código válido y activa. */
export async function confirmTotpAction(formData: FormData) {
  const user = await requirePermission();
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const code = String(formData.get("code") ?? "");
  if (!record.totpSecret || !verifyTotp(decrypt(record.totpSecret), code)) {
    redirect("/perfil?2fa=configurar&error=codigo");
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { totpEnabled: true } });
    await writeAudit({ userId: user.id, action: "TOTP_ENABLE", entityType: "User", entityId: user.id }, tx);
  });
  revalidatePath("/perfil");
  redirect("/perfil?2fa=activado");
}

export async function disableTotpAction(formData: FormData) {
  const user = await requirePermission();
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const okPassword = await verifyPassword(record.passwordHash, String(formData.get("password") ?? ""));
  const okCode = !!record.totpSecret && verifyTotp(decrypt(record.totpSecret), String(formData.get("code") ?? ""));
  if (!okPassword || !okCode) redirect("/perfil?error=desactivar");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecret: null } });
    await writeAudit({ userId: user.id, action: "TOTP_DISABLE", entityType: "User", entityId: user.id }, tx);
  });
  redirect("/perfil?2fa=desactivado");
}
