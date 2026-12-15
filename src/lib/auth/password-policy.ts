import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { normalizePassword, passwordMessage, type PasswordContext } from "../validation/password";

/**
 * Verificación de contraseñas nuevas (SEC-008, NIST SP 800-63B §3.1.1.2):
 * reglas síncronas + lista local de contraseñas comprometidas + (opcional) Have I Been Pwned
 * por k-anonimato (solo se envían los 5 primeros caracteres hex del SHA-1; nunca la
 * contraseña ni el usuario). HIBP se activa con PASSWORD_BREACH_CHECK=hibp y, si no responde
 * en 2 s, se continúa solo con la lista local.
 */
let compromised: Set<string> | null = null;

function compromisedSet(): Set<string> {
  if (compromised) return compromised;
  try {
    const file = join(process.cwd(), "data", "compromised-passwords.txt.gz");
    compromised = new Set(gunzipSync(readFileSync(file)).toString("utf8").split("\n").filter(Boolean));
  } catch (err) {
    console.error("[password-policy] no se pudo cargar la lista de contraseñas comprometidas", (err as Error).message);
    compromised = new Set();
  }
  return compromised;
}

export function isLocallyCompromised(pw: string): boolean {
  return compromisedSet().has(normalizePassword(pw).toLowerCase());
}

/** Número de apariciones en HIBP, o null si no se consultó o falló. */
export async function hibpCount(pw: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  if (process.env.PASSWORD_BREACH_CHECK !== "hibp") return null;
  const sha1 = createHash("sha1").update(normalizePassword(pw), "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "sca-password-check" },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    for (const line of (await res.text()).split("\n")) {
      const [s, n] = line.trim().split(":");
      if (s === suffix) return Number(n) || 0;
    }
    return 0;
  } catch {
    return null;
  }
}

/** Mensaje de error para una contraseña nueva, o null si es aceptable. */
export async function checkNewPassword(pw: string, ctx: PasswordContext = {}): Promise<string | null> {
  const msg = passwordMessage(pw, ctx);
  if (msg) return msg;
  if (isLocallyCompromised(pw)) return "Esa contraseña aparece en listas de contraseñas filtradas o comunes. Elige otra.";
  const n = await hibpCount(pw);
  if (n && n > 0) return "Esa contraseña aparece en filtraciones de datos públicas. Elige otra.";
  return null;
}
