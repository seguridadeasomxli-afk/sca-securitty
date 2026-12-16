"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { writeAudit } from "@/lib/audit";
import { decrypt, encrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  consumeTotp,
  hasStrongFactor,
  mfaStatus,
  regenerateRecoveryCodes,
  webauthnRegister,
  webauthnRegistrationOptions,
} from "./mfa";
import { mfaRequiredForRole } from "./mfa-policy";
import { verifyPassword } from "./password";
import { MFA_ENROLL_PATH, requireSessionUser } from "./session";
import { requireRecentAuth } from "./reauth";
import { generateTotpSecret, totpStep } from "./totp";

/**
 * Gestión del segundo factor de la propia cuenta (SEC-007). Usan `requireSessionUser`
 * porque deben funcionar durante la inscripción obligatoria. Quitar un factor exige la
 * contraseña (reautenticación) y nunca deja sin factor a un rol que lo exige.
 */
const RETURN_PATHS = new Set(["/perfil", MFA_ENROLL_PATH]);

function back(formData: FormData): string {
  const p = String(formData.get("returnTo") ?? "/perfil");
  return RETURN_PATHS.has(p) ? p : "/perfil";
}

/**
 * Agregar un factor cuando ya hay uno inscrito exige identidad reciente (SEC-021): con una
 * sesión robada no se puede sumar un autenticador propio. La primera inscripción no.
 */
async function stepUpIfEnrolled(user: Awaited<ReturnType<typeof requireSessionUser>>): Promise<void> {
  if (hasStrongFactor(await mfaStatus(user.id))) await requireRecentAuth(user, "/perfil");
}

/** TOTP paso 1: genera un secreto pendiente (aún no activo). */
export async function startTotpSetupAction(formData: FormData) {
  const user = await requireSessionUser();
  await stepUpIfEnrolled(user);
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  if (!record.totpEnabled) {
    await prisma.user.update({ where: { id: user.id }, data: { totpSecret: encrypt(generateTotpSecret()), totpLastStep: null } });
  }
  redirect(`${back(formData)}?2fa=configurar`);
}

/** TOTP paso 2: confirma con un código válido y activa. El código queda consumido. */
export async function confirmTotpAction(formData: FormData) {
  const user = await requireSessionUser();
  const to = back(formData);
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  const step = record.totpSecret && !record.totpEnabled ? totpStep(decrypt(record.totpSecret), String(formData.get("code") ?? "")) : null;
  if (step === null) redirect(`${to}?2fa=configurar&error=codigo`);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { totpEnabled: true, totpLastStep: step } });
    await writeAudit({ userId: user.id, action: "TOTP_ENABLE", entityType: "User", entityId: user.id }, tx);
  });
  revalidatePath(to);
  redirect(`${to}?2fa=activado`);
}

export async function disableTotpAction(formData: FormData) {
  const user = await requireSessionUser();
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { role: true } });
  const okPassword = await verifyPassword(record.passwordHash, String(formData.get("password") ?? ""));
  const okCode = okPassword && (await consumeTotp(record, String(formData.get("code") ?? "")));
  if (!okPassword || !okCode) redirect("/perfil?error=desactivar");
  const status = await mfaStatus(user.id);
  if (mfaRequiredForRole(record.role.key) && status.webauthn === 0) redirect("/perfil?error=ultimo-factor");
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecret: null, totpLastStep: null } });
    await writeAudit({ userId: user.id, action: "TOTP_DISABLE", entityType: "User", entityId: user.id }, tx);
  });
  redirect("/perfil?2fa=desactivado");
}

// --- Passkeys ------------------------------------------------------------------------------

export async function beginPasskeyRegistrationAction() {
  const user = await requireSessionUser();
  await stepUpIfEnrolled(user);
  return webauthnRegistrationOptions(user);
}

export async function finishPasskeyRegistrationAction(challengeId: string, response: RegistrationResponseJSON, name: string): Promise<{ ok: boolean; message?: string }> {
  const user = await requireSessionUser();
  try {
    const cred = await webauthnRegister(user.id, challengeId, response, name);
    await writeAudit({ userId: user.id, action: "WEBAUTHN_ADD", entityType: "User", entityId: user.id, after: { credential: cred.id, name: cred.name, deviceType: cred.deviceType } });
    revalidatePath("/perfil");
    revalidatePath(MFA_ENROLL_PATH);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "No se pudo registrar la llave." };
  }
}

export async function removePasskeyAction(formData: FormData) {
  const user = await requireSessionUser();
  const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { role: true } });
  if (!(await verifyPassword(record.passwordHash, String(formData.get("password") ?? "")))) redirect("/perfil?error=passkey");
  const id = String(formData.get("id") ?? "");
  const cred = await prisma.webAuthnCredential.findFirst({ where: { id, userId: user.id } });
  if (!cred) redirect("/perfil");
  const status = await mfaStatus(user.id);
  if (mfaRequiredForRole(record.role.key) && !status.totp && status.webauthn <= 1) redirect("/perfil?error=ultimo-factor");
  await prisma.webAuthnCredential.delete({ where: { id: cred.id } });
  await writeAudit({ userId: user.id, action: "WEBAUTHN_REMOVE", entityType: "User", entityId: user.id, before: { credential: cred.id, name: cred.name } });
  redirect("/perfil?passkey=eliminada");
}

// --- Códigos de recuperación -------------------------------------------------------------

export interface RecoveryState {
  codes?: string[];
  error?: string;
}

/**
 * Genera (o reemplaza) los códigos. Solo con un factor fuerte inscrito. La primera vez,
 * durante la inscripción, no se pide contraseña (la sesión es recién autenticada); para
 * regenerar sí.
 */
export async function generateRecoveryCodesAction(_prev: RecoveryState, formData: FormData): Promise<RecoveryState> {
  const user = await requireSessionUser();
  const status = await mfaStatus(user.id);
  if (!hasStrongFactor(status)) return { error: "Primero activa una app de autenticación o una passkey." };
  const existing = await prisma.mfaRecoveryCode.count({ where: { userId: user.id } });
  if (existing > 0) {
    const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await verifyPassword(record.passwordHash, String(formData.get("password") ?? "")))) {
      return { error: "Contraseña incorrecta." };
    }
  }
  const codes = await regenerateRecoveryCodes(user.id);
  await writeAudit({ userId: user.id, action: "RECOVERY_CODES_REGENERATE", entityType: "User", entityId: user.id, after: { count: codes.length } });
  return { codes };
}
