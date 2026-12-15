/**
 * Política de segundo factor por rol (SEC-007, D-S13).
 * - Obligatorio (TOTP o passkey): todos los roles salvo los de abajo, incluidos roles nuevos.
 * - Guardia: segundo factor = tableta registrada de la caseta + PIN (D-S01, ola 1.7); TOTP
 *   opcional.
 * - Anfitrión: opcional (solo pre-registra visitas de su sitio).
 * La lista vive en código (no en BD) para que nadie la relaje desde la interfaz.
 */
export const MFA_OPTIONAL_ROLES = new Set(["GUARD", "HOST"]);

export function mfaRequiredForRole(roleKey: string): boolean {
  return !MFA_OPTIONAL_ROLES.has(roleKey);
}
