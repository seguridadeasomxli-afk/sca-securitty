/**
 * Validación de configuración al arranque (SEC-002, D-S11). En producción el servidor NO
 * arranca con secretos de ejemplo o débiles: un AUTH_SECRET conocido permitiría a cualquiera
 * firmar una sesión de superadministrador.
 *
 * Sin dependencias de Node para poder probarse en unitarias.
 */
export interface ConfigIssue {
  level: "error" | "warning";
  key: string;
  message: string;
}

/** Valores publicados en el repositorio o en la documentación: nunca válidos en producción. */
const KNOWN_SECRETS = new Set([
  "cambia-esto-por-un-secreto-largo-y-aleatorio",
  "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
  "secret",
  "changeme",
]);
const WEAK_DB_PASSWORDS = new Set(["sca", "sca_app_dev", "sca_ro_dev", "postgres", "password", "changeme"]);

function distinctChars(s: string) {
  return new Set(s).size;
}

function base64Bytes(v: string): number {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return -1;
  return Buffer.from(v, "base64").length;
}

function dbPassword(url: string | undefined): { host: string; password: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return { host: u.hostname, password: decodeURIComponent(u.password) };
  } catch {
    return null;
  }
}

/**
 * `env.NODE_ENV === "production"`: secretos obligatorios y fuertes.
 * `env.SCA_DEPLOYMENT === "production"` (compose de producción): además contraseñas de BD,
 * HTTPS y separación de roles de BD.
 */
export function checkConfig(env: Record<string, string | undefined>): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const prod = env.NODE_ENV === "production";
  const deployment = env.SCA_DEPLOYMENT === "production";
  const sev = (strict: boolean): ConfigIssue["level"] => (strict ? "error" : "warning");

  const auth = env.AUTH_SECRET ?? "";
  if (!auth) issues.push({ level: "error", key: "AUTH_SECRET", message: "No está definida." });
  else if (KNOWN_SECRETS.has(auth) || auth.includes("cambia-esto")) issues.push({ level: sev(prod), key: "AUTH_SECRET", message: "Es el valor de ejemplo del repositorio. Genera uno con: openssl rand -base64 32" });
  else if (auth.length < 32 || distinctChars(auth) < 12) issues.push({ level: sev(prod), key: "AUTH_SECRET", message: "Es demasiado corta o repetitiva (mínimo 32 caracteres aleatorios)." });

  const enc = env.ENCRYPTION_KEY ?? "";
  if (!enc) issues.push({ level: "error", key: "ENCRYPTION_KEY", message: "No está definida." });
  else if (KNOWN_SECRETS.has(enc)) issues.push({ level: sev(prod), key: "ENCRYPTION_KEY", message: "Es el valor de ejemplo del repositorio. Genera una con: openssl rand -base64 32" });
  else if (base64Bytes(enc) !== 32) issues.push({ level: "error", key: "ENCRYPTION_KEY", message: "Debe ser de exactamente 32 bytes en base64." });
  else if (distinctChars(Buffer.from(enc, "base64").toString("hex")) < 10) issues.push({ level: sev(prod), key: "ENCRYPTION_KEY", message: "No parece aleatoria." });

  // SEC-026: contacto de security.txt y política de divulgación
  if (deployment && !env.SCA_SECURITY_CONTACT?.trim()) issues.push({ level: "warning", key: "SCA_SECURITY_CONTACT", message: "Define el correo o URL para reportes de seguridad (/.well-known/security.txt)." });
  // SEC-011: sin SMTP la recuperación de contraseña no puede enviar el enlace
  if (deployment && !env.SMTP_HOST?.trim()) issues.push({ level: "warning", key: "SMTP_HOST", message: "Sin SMTP no llegan los enlaces de recuperación de contraseña ni los avisos de seguridad." });
  // SEC-023: gafetes heredados sin firma siguen valiendo hasta activar la exigencia
  if (deployment && env.SCA_BADGE_REQUIRE_SIGNED !== "true") issues.push({ level: "warning", key: "SCA_BADGE_REQUIRE_SIGNED", message: "Los gafetes impresos sin firma aún se aceptan; al terminar de reimprimirlos activa SCA_BADGE_REQUIRE_SIGNED=true." });
  if (auth && enc && auth === enc) issues.push({ level: sev(prod), key: "ENCRYPTION_KEY", message: "No debe ser igual a AUTH_SECRET." });

  const app = dbPassword(env.DATABASE_URL);
  const owner = dbPassword(env.MIGRATE_DATABASE_URL);
  if (app && WEAK_DB_PASSWORDS.has(app.password)) issues.push({ level: sev(deployment), key: "DATABASE_URL", message: "Usa una contraseña de base de datos por defecto." });
  if (deployment && env.DATABASE_URL && env.MIGRATE_DATABASE_URL && env.DATABASE_URL === env.MIGRATE_DATABASE_URL)
    issues.push({ level: "error", key: "DATABASE_URL", message: "La app no debe conectarse con el rol dueño del esquema (usa sca_app; ver prisma/sql/roles.sql)." });
  if (owner && WEAK_DB_PASSWORDS.has(owner.password)) issues.push({ level: sev(deployment), key: "MIGRATE_DATABASE_URL", message: "Usa una contraseña de base de datos por defecto." });

  for (const key of ["AUTH_URL", "APP_URL"] as const) {
    const v = env[key];
    if (!v) continue;
    try {
      const u = new URL(v);
      const local = ["localhost", "127.0.0.1", "::1"].includes(u.hostname);
      if (u.protocol !== "https:" && !local) issues.push({ level: sev(deployment), key, message: "Debe usar https:// (cámara, PWA y cookies seguras lo requieren)." });
    } catch {
      issues.push({ level: "error", key, message: "No es una URL válida." });
    }
  }
  if (deployment && env.REDIS_URL && !/^rediss?:\/\/[^@]*:[^@]+@/.test(env.REDIS_URL))
    issues.push({ level: "error", key: "REDIS_URL", message: "Redis debe requerir contraseña (redis://:contraseña@host:6379)." });
  if (env.SCA_DEMO_HINTS === "1" && (prod || deployment))
    issues.push({ level: sev(deployment), key: "SCA_DEMO_HINTS", message: "Es solo para la demo local (en producción se ignora); quítala." });
  return issues;
}
