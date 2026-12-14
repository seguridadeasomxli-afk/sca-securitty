/** Política de contraseñas: mínimo 10 caracteres con mayúscula, minúscula, número y símbolo. */
export const PASSWORD_MIN_LENGTH = 10;

export function passwordIssues(pw: string): string[] {
  const issues: string[] = [];
  if (pw.length < PASSWORD_MIN_LENGTH) issues.push(`al menos ${PASSWORD_MIN_LENGTH} caracteres`);
  if (!/[A-ZÁÉÍÓÚÑ]/.test(pw)) issues.push("una mayúscula");
  if (!/[a-záéíóúñ]/.test(pw)) issues.push("una minúscula");
  if (!/\d/.test(pw)) issues.push("un número");
  if (!/[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ]/.test(pw)) issues.push("un símbolo");
  return issues;
}

export function passwordMessage(pw: string): string | null {
  const issues = passwordIssues(pw);
  return issues.length ? `La contraseña debe tener ${issues.join(", ")}.` : null;
}
