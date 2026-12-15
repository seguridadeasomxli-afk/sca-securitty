/**
 * Política de contraseñas NIST SP 800-63B (SEC-008): longitud mínima de 12, sin reglas de
 * composición, sin expiración forzada. Se acepta cualquier carácter Unicode (incluye espacios:
 * se recomiendan frases). Estas reglas son síncronas y se usan en cliente y servidor; la
 * verificación contra contraseñas comprometidas está en `src/lib/auth/password-policy.ts`.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export interface PasswordContext {
  username?: string | null;
  email?: string | null;
  name?: string | null;
}

/** Palabras del contexto del servicio (NIST: "context-specific words"). */
const CONTEXT_WORDS = ["sca", "control", "acceso", "accesos", "caseta", "seguridad", "vigilancia", "guardia", "password", "contraseña", "demo"];

/** Normalización NFKC (NIST §5.1.1.2): la misma contraseña escrita con otra composición Unicode es la misma. */
export function normalizePassword(pw: string): string {
  return pw.normalize("NFKC");
}

function length(pw: string): number {
  return [...pw].length;
}

/** Solo un carácter repetido o una secuencia ascendente/descendente (aaaa…, 1234…, abcd…). */
function isTrivialPattern(pw: string): boolean {
  const cps = [...pw.toLowerCase()].map((c) => c.codePointAt(0)!);
  if (new Set(cps).size <= 2) return true;
  const step = cps[1]! - cps[0]!;
  if (Math.abs(step) === 1 && cps.every((c, i) => i === 0 || c - cps[i - 1]! === step)) return true;
  return false;
}

/** Quita dígitos, símbolos y espacios: "Seguridad2026!" → "seguridad". */
function lettersOnly(pw: string): string {
  return pw.toLowerCase().replace(/[^\p{L}]/gu, "");
}

export function passwordIssues(raw: string, ctx: PasswordContext = {}): string[] {
  const pw = normalizePassword(raw);
  const issues: string[] = [];
  const len = length(pw);
  if (len < PASSWORD_MIN_LENGTH) issues.push(`debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`);
  if (len > PASSWORD_MAX_LENGTH) issues.push(`debe tener como máximo ${PASSWORD_MAX_LENGTH} caracteres`);
  if (len >= PASSWORD_MIN_LENGTH && isTrivialPattern(pw)) issues.push("no puede ser una repetición ni una secuencia");
  const lower = pw.toLowerCase();
  const personal = [ctx.username, ctx.email?.split("@")[0], ...(ctx.name ?? "").split(/\s+/)]
    .map((s) => (s ?? "").toLowerCase().trim())
    .filter((s) => s.length >= 4);
  if (personal.some((p) => lower.includes(p))) issues.push("no puede contener tu nombre ni tu usuario");
  const letters = lettersOnly(pw);
  if (letters.length > 0 && CONTEXT_WORDS.includes(letters)) issues.push("no puede basarse en el nombre del sistema");
  return issues;
}

export function passwordMessage(pw: string, ctx: PasswordContext = {}): string | null {
  const issues = passwordIssues(pw, ctx);
  return issues.length ? `La contraseña ${issues.join("; ")}.` : null;
}

export const PASSWORD_HINT = `Mínimo ${PASSWORD_MIN_LENGTH} caracteres. Se recomienda una frase fácil de recordar (puede llevar espacios). No uses tu nombre, tu usuario ni contraseñas conocidas.`;
