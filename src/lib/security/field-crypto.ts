import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { deriveKey } from "../keys";

/**
 * Cifrado de campos sensibles (SEC-013, D-S16).
 *
 * Cifrado por sobre: cada valor tiene su propia llave de datos (DEK, 256 bits aleatorios) que
 * cifra el texto con AES-256-GCM; la DEK se guarda envuelta (AES-256-GCM) con la llave maestra
 * `field-kek/v1`, derivada de ENCRYPTION_KEY (secreto fuera de la BD y de los respaldos). El
 * nombre del campo va como datos autenticados: un valor no puede moverse a otra columna.
 *
 * Formato: `ef1:` + base64url( ivK(12) | DEK envuelta(32) | tagK(16) | ivD(12) | tagD(16) | texto cifrado ).
 *
 * Búsqueda: índice ciego HMAC-SHA256 (`field-hmac/v1`) del valor normalizado. Solo admite
 * coincidencia exacta (D-S06).
 */
export const FIELD_PREFIX = "ef1:";

/** Campos cifrados por modelo y su columna de índice ciego (null = sin búsqueda). */
export const ENCRYPTED_FIELDS: Readonly<Record<string, Readonly<Record<string, string | null>>>> = {
  Person: { idNumber: "idNumberHash", phone: null },
  Employee: { phone: null },
  DriverProfile: { licenseNumber: "licenseNumberHash" },
  RestrictedEntry: { idNumber: "idNumberHash" },
  AccessRecord: { idNumber: "idNumberHash" },
  CargoAccess: { licenseNumber: "licenseNumberHash" },
  PensionStay: { licenseNumber: "licenseNumberHash" },
};

/** Nombres de campo cifrados (para descifrar resultados sin conocer el modelo). */
export const ENCRYPTED_FIELD_NAMES: ReadonlySet<string> = new Set(Object.values(ENCRYPTED_FIELDS).flatMap((f) => Object.keys(f)));

export function isEncrypted(v: unknown): v is string {
  return typeof v === "string" && v.startsWith(FIELD_PREFIX);
}

export function encryptField(field: string, plain: string): string {
  const dek = randomBytes(32);
  const ivK = randomBytes(12);
  const wrap = createCipheriv("aes-256-gcm", deriveKey("field-kek/v1"), ivK, { authTagLength: 16 });
  wrap.setAAD(Buffer.from("sca-dek"));
  const wrapped = Buffer.concat([wrap.update(dek), wrap.final()]);
  const tagK = wrap.getAuthTag();
  const ivD = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", dek, ivD, { authTagLength: 16 });
  c.setAAD(Buffer.from(`sca-field:${field}`));
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const tagD = c.getAuthTag();
  dek.fill(0);
  return FIELD_PREFIX + Buffer.concat([ivK, wrapped, tagK, ivD, tagD, ct]).toString("base64url");
}

export function decryptField(field: string, value: string): string {
  if (!isEncrypted(value)) return value; // dato anterior a la migración
  const buf = Buffer.from(value.slice(FIELD_PREFIX.length), "base64url");
  if (buf.length < 12 + 32 + 16 + 12 + 16) throw new Error("Campo cifrado inválido");
  const ivK = buf.subarray(0, 12);
  const wrapped = buf.subarray(12, 44);
  const tagK = buf.subarray(44, 60);
  const ivD = buf.subarray(60, 72);
  const tagD = buf.subarray(72, 88);
  const ct = buf.subarray(88);
  const unwrap = createDecipheriv("aes-256-gcm", deriveKey("field-kek/v1"), ivK, { authTagLength: 16 });
  unwrap.setAAD(Buffer.from("sca-dek"));
  unwrap.setAuthTag(tagK);
  const dek = Buffer.concat([unwrap.update(wrapped), unwrap.final()]);
  try {
    const d = createDecipheriv("aes-256-gcm", dek, ivD, { authTagLength: 16 });
    d.setAAD(Buffer.from(`sca-field:${field}`));
    d.setAuthTag(tagD);
    return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
  } finally {
    dek.fill(0);
  }
}

/** Normalización para el índice ciego: mayúsculas, solo letras y dígitos (igual que la caseta). */
export function normalizeForIndex(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Índice ciego de un identificador. Comparte espacio entre identificación y licencia porque la
 * lista restringida cruza ambos (un chofer se identifica con su licencia federal).
 */
export function blindIndex(value: string | null | undefined): string | null {
  const n = normalizeForIndex(value ?? "");
  if (!n) return null;
  return createHmac("sha256", deriveKey("field-hmac/v1")).update(n).digest("hex");
}

export { maskTail } from "../mask";

/**
 * Acompañantes de carga (`cargo_access.companions`, JSON): la identificación se guarda cifrada
 * en el mismo JSON (el registro de acceso de cada acompañante ya la guarda en su columna).
 */
export function encryptCompanions<T extends { idNumber?: unknown }>(list: readonly T[] | null | undefined): T[] {
  return (list ?? []).map((c) =>
    typeof c.idNumber === "string" && c.idNumber && !isEncrypted(c.idNumber) ? { ...c, idNumber: encryptField("idNumber", c.idNumber) } : c,
  );
}
