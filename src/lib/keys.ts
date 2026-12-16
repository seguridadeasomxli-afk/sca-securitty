import { createPrivateKey, createPublicKey, hkdfSync, type KeyObject } from "node:crypto";

/**
 * Llaves por propósito (SEC-025, D-S11). Ninguna llave se usa para dos cosas: cada propósito
 * se deriva con HKDF-SHA256 de un secreto raíz, con su propia etiqueta y versión.
 *
 *   AUTH_SECRET     → Auth.js (JWT de sesión, lo usa la librería tal cual), URLs de evidencias,
 *                     token de tareas internas
 *   ENCRYPTION_KEY  → cifrado de secretos TOTP y de campos sensibles, firma de la bitácora
 *
 * Rotación: ver security/POLITICA_SEGURIDAD_APLICACION.md. Cambiar la versión de la etiqueta
 * invalida solo ese propósito.
 */
export type KeyPurpose =
  | "evidence-url/v1"
  | "task-token/v1"
  | "field-hmac/v1"
  | "field-kek/v1"
  | "audit-signing/v1"
  | "device-pin/v1"
  | "offline-queue/v1"
  | "recovery-code/v1"
  | "password-reset/v1"
  | "known-device/v1"
  | "visit-qr/v1"
  | "badge-qr/v1";

const ROOT: Record<KeyPurpose, "AUTH_SECRET" | "ENCRYPTION_KEY"> = {
  "evidence-url/v1": "AUTH_SECRET",
  "task-token/v1": "AUTH_SECRET",
  "field-hmac/v1": "ENCRYPTION_KEY",
  "field-kek/v1": "ENCRYPTION_KEY",
  "audit-signing/v1": "ENCRYPTION_KEY",
  "device-pin/v1": "ENCRYPTION_KEY",
  "offline-queue/v1": "ENCRYPTION_KEY",
  "recovery-code/v1": "ENCRYPTION_KEY",
  "password-reset/v1": "AUTH_SECRET",
  "known-device/v1": "AUTH_SECRET",
  "visit-qr/v1": "ENCRYPTION_KEY",
  "badge-qr/v1": "ENCRYPTION_KEY",
};

const cache = new Map<KeyPurpose, Buffer>();

function rootSecret(name: "AUTH_SECRET" | "ENCRYPTION_KEY"): Buffer {
  const raw = process.env[name];
  if (!raw) throw new Error(`${name} no está configurada`);
  return name === "ENCRYPTION_KEY" ? Buffer.from(raw, "base64") : Buffer.from(raw, "utf8");
}

/** 32 bytes derivados para `purpose`. */
export function deriveKey(purpose: KeyPurpose): Buffer {
  let k = cache.get(purpose);
  if (!k) {
    k = Buffer.from(hkdfSync("sha256", rootSecret(ROOT[purpose]), Buffer.from("sca-kdf-salt-v1"), Buffer.from(`sca/${purpose}`), 32));
    cache.set(purpose, k);
  }
  return k;
}

/** Par Ed25519 para firmar exportaciones de la bitácora (verificable sin el secreto). */
export function auditSigningKeys(): { privateKey: KeyObject; publicKey: KeyObject } {
  const seed = deriveKey("audit-signing/v1");
  // PKCS#8 de Ed25519 = prefijo fijo + semilla de 32 bytes
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  return { privateKey, publicKey: createPublicKey(privateKey) };
}

/** Solo para pruebas: olvida las llaves derivadas en memoria. */
export function resetKeyCache() {
  cache.clear();
}
