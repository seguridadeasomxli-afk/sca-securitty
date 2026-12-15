import { hash, verify } from "@node-rs/argon2";
import { normalizePassword } from "../validation/password";

// Parámetros Argon2id recomendados por OWASP (m=19 MiB, t=2, p=1).
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

/** Las contraseñas se normalizan con NFKC antes de derivarse (NIST 800-63B §5.1.1.2). */
export function hashPassword(plain: string): Promise<string> {
  return hash(normalizePassword(plain), OPTIONS);
}

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    const normalized = normalizePassword(plain);
    if (await verify(hashed, normalized)) return true;
    // Contraseñas guardadas antes de normalizar (solo difieren si llevan Unicode compuesto)
    return normalized !== plain ? await verify(hashed, plain) : false;
  } catch {
    return false;
  }
}

/** true si el hash no es Argon2id con los parámetros vigentes (se rehace al iniciar sesión). */
export function needsRehash(hashed: string): boolean {
  const { memoryCost: m, timeCost: t, parallelism: p } = OPTIONS;
  return !hashed.startsWith(`$argon2id$v=19$m=${m},t=${t},p=${p}$`);
}

let dummyHash: Promise<string> | null = null;

/**
 * Consume el mismo tiempo que una verificación real cuando el usuario no existe, está
 * inactivo o bloqueado, para que el tiempo de respuesta no revele cuentas (SEC-009).
 */
export async function burnPasswordCheck(plain: string): Promise<false> {
  dummyHash ??= hash("sca-dummy-password-for-timing", OPTIONS);
  await verify(await dummyHash, normalizePassword(plain)).catch(() => false);
  return false;
}
