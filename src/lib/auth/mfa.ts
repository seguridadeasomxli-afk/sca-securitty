import { createHmac, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { prisma } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { deriveKey } from "@/lib/keys";
import { totpStep } from "./totp";

/**
 * Segundo factor (SEC-007): TOTP con anti-repetición, passkeys/llaves FIDO2 (WebAuthn) y
 * códigos de recuperación de un solo uso. Política por rol en `mfa-policy.ts`.
 */

// --- TOTP ------------------------------------------------------------------------------

/**
 * Acepta el código solo si su periodo es posterior al último aceptado. La actualización es
 * condicional (atómica): dos peticiones simultáneas con el mismo código no pasan ambas.
 */
export async function consumeTotp(user: { id: string; totpSecret: string | null }, token: string, now = Date.now()): Promise<boolean> {
  if (!user.totpSecret) return false;
  const step = totpStep(decrypt(user.totpSecret), token, now);
  if (step === null) return false;
  const updated = await prisma.$executeRaw`
    UPDATE users SET "totpLastStep" = ${step}
    WHERE id = ${user.id} AND ("totpLastStep" IS NULL OR "totpLastStep" < ${step})`;
  return updated === 1;
}

// --- Códigos de recuperación -------------------------------------------------------------

export const RECOVERY_CODE_COUNT = 10;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I

function normalizeRecovery(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return createHmac("sha256", deriveKey("recovery-code/v1")).update(normalizeRecovery(code)).digest("hex");
}

/** 10 códigos de 10 caracteres (50 bits) en formato XXXXX-XXXXX. Reemplaza los anteriores. */
export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const bytes = randomBytes(10);
    const chars = [...bytes].map((b) => ALPHABET[b % 32]).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
  await prisma.$transaction([
    prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
    prisma.mfaRecoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) }),
  ]);
  return codes;
}

/** Marca el código como usado (una sola vez, atómico). */
export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  if (normalizeRecovery(code).length !== 10) return false;
  const r = await prisma.mfaRecoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  });
  return r.count === 1;
}

export async function remainingRecoveryCodes(userId: string): Promise<number> {
  return prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
}

// --- WebAuthn ----------------------------------------------------------------------------

const CHALLENGE_TTL_MS = 5 * 60_000;

export function relyingParty(): { rpID: string; origin: string; rpName: string } {
  const url = new URL(process.env.APP_URL || process.env.AUTH_URL || "http://localhost:3000");
  return { rpID: url.hostname, origin: url.origin, rpName: "SCA Control de Accesos" };
}

async function saveChallenge(purpose: string, challenge: string, userId: string | null): Promise<string> {
  await prisma.authChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const row = await prisma.authChallenge.create({
    data: { purpose, challenge, userId, expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS) },
  });
  return row.id;
}

/** Recupera y elimina el reto (un solo uso). */
async function takeChallenge(id: string, purpose: string, userId: string | null): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ challenge: string; userId: string | null; expiresAt: Date }[]>`
    DELETE FROM auth_challenges WHERE id = ${id} AND purpose = ${purpose}
    RETURNING challenge, "userId", "expiresAt"`;
  const row = rows[0];
  if (!row || row.expiresAt < new Date()) return null;
  if (userId !== null && row.userId !== userId) return null;
  return row.challenge;
}

export async function webauthnRegistrationOptions(user: { id: string; username: string; name: string }) {
  const { rpID, rpName } = relyingParty();
  const existing = await prisma.webAuthnCredential.findMany({ where: { userId: user.id }, select: { credentialId: true, transports: true } });
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.username,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((c) => ({ id: c.credentialId, transports: c.transports as AuthenticatorTransport[] })),
    // Passkey detectable: el inicio de sesión no necesita revelar qué credenciales tiene cada usuario
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  const challengeId = await saveChallenge("webauthn-register", options.challenge, user.id);
  return { options, challengeId };
}

export async function webauthnRegister(userId: string, challengeId: string, response: RegistrationResponseJSON, name: string) {
  const expectedChallenge = await takeChallenge(challengeId, "webauthn-register", userId);
  if (!expectedChallenge) throw new Error("El reto expiró. Intenta de nuevo.");
  const { rpID, origin } = relyingParty();
  const v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  if (!v.verified || !v.registrationInfo) throw new Error("No se pudo verificar la llave.");
  const { credential, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
  return prisma.webAuthnCredential.create({
    data: {
      userId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: BigInt(credential.counter),
      transports: credential.transports ?? [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      name: name.trim().slice(0, 60) || "Llave de seguridad",
    },
  });
}

/** Opciones de autenticación sin lista de credenciales (no revela si el usuario tiene passkeys). */
export async function webauthnLoginOptions() {
  const { rpID } = relyingParty();
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required", allowCredentials: [] });
  const challengeId = await saveChallenge("webauthn-login", options.challenge, null);
  return { options, challengeId };
}

/** Verifica una aserción de una credencial que pertenezca a `userId`. */
export async function webauthnVerifyLogin(userId: string, challengeId: string, response: AuthenticationResponseJSON): Promise<boolean> {
  const expectedChallenge = await takeChallenge(challengeId, "webauthn-login", null);
  if (!expectedChallenge) return false;
  const cred = await prisma.webAuthnCredential.findUnique({ where: { credentialId: response.id } });
  if (!cred || cred.userId !== userId) return false;
  const { rpID, origin } = relyingParty();
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: cred.credentialId, publicKey: new Uint8Array(cred.publicKey), counter: Number(cred.counter), transports: cred.transports as AuthenticatorTransport[] },
    });
    if (!v.verified) return false;
    // Contador: si retrocede, la librería ya rechaza (posible clon de la llave)
    await prisma.webAuthnCredential.update({
      where: { id: cred.id },
      data: { counter: BigInt(v.authenticationInfo.newCounter), lastUsedAt: new Date() },
    });
    return true;
  } catch {
    return false;
  }
}

// --- Estado ------------------------------------------------------------------------------

export interface MfaStatus {
  totp: boolean;
  webauthn: number;
  recoveryRemaining: number;
}

export async function mfaStatus(userId: string): Promise<MfaStatus> {
  const [user, webauthn, recoveryRemaining] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { totpEnabled: true, totpSecret: true } }),
    prisma.webAuthnCredential.count({ where: { userId } }),
    remainingRecoveryCodes(userId),
  ]);
  return { totp: user.totpEnabled && !!user.totpSecret, webauthn, recoveryRemaining };
}

export function hasStrongFactor(s: MfaStatus): boolean {
  return s.totp || s.webauthn > 0;
}
