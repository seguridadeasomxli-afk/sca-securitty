import { Secret, TOTP } from "otpauth";

const ISSUER = "SCA Control de Accesos";
const PERIOD = 30;

export function generateTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function totpUri(secretBase32: string, account: string): string {
  return new TOTP({ issuer: ISSUER, label: account, secret: Secret.fromBase32(secretBase32) }).toString();
}

/**
 * Periodo (contador de 30 s) del código si es válido con ventana de ±1, o null.
 * El llamador debe exigir que sea mayor que el último aceptado (anti-repetición, SEC-007).
 */
export function totpStep(secretBase32: string, token: string, now = Date.now()): number | null {
  const clean = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const totp = new TOTP({ issuer: ISSUER, secret: Secret.fromBase32(secretBase32), period: PERIOD });
  const delta = totp.validate({ token: clean, window: 1, timestamp: now });
  if (delta === null) return null;
  return Math.floor(now / 1000 / PERIOD) + delta;
}

/** Validez sin anti-repetición (solo para confirmar la inscripción de un secreto nuevo). */
export function verifyTotp(secretBase32: string, token: string): boolean {
  return totpStep(secretBase32, token) !== null;
}

export function currentTotp(secretBase32: string, now = Date.now()): string {
  return new TOTP({ issuer: ISSUER, secret: Secret.fromBase32(secretBase32), period: PERIOD }).generate({ timestamp: now });
}
