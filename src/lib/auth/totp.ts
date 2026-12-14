import { Secret, TOTP } from "otpauth";

const ISSUER = "SCA Control de Accesos";

export function generateTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

export function totpUri(secretBase32: string, account: string): string {
  return new TOTP({ issuer: ISSUER, label: account, secret: Secret.fromBase32(secretBase32) }).toString();
}

/** Acepta una ventana de ±1 periodo (30 s) para tolerar desfase de reloj. */
export function verifyTotp(secretBase32: string, token: string): boolean {
  const clean = token.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  const totp = new TOTP({ issuer: ISSUER, secret: Secret.fromBase32(secretBase32) });
  return totp.validate({ token: clean, window: 1 }) !== null;
}

export function currentTotp(secretBase32: string): string {
  return new TOTP({ issuer: ISSUER, secret: Secret.fromBase32(secretBase32) }).generate();
}
