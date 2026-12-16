import "server-only";
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { deriveKey } from "./keys";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { EvidenceKind } from "@prisma/client";
import { prisma, type Tx } from "./db";
import { sanitizeImage, type ImageMime } from "./security/image-sanitize";
import { malwareFailOpen, malwareScanEnabled, scanBytes } from "./security/malware-scan";
import { raiseSecurityAlert } from "./security/alerts";
import { enforceQuota, QuotaError } from "./security/limits";
import { log } from "./log";

/**
 * Almacenamiento de evidencias (D-023).
 * - `local` (predeterminado): archivos en disco bajo STORAGE_LOCAL_DIR.
 * - `s3`: cualquier servicio S3 compatible (AWS, SeaweedFS, RustFS, MinIO...).
 * En ambos casos el navegador nunca accede directo al almacenamiento: las imágenes
 * se sirven por `/api/evidencias/:id` con URL firmada (HMAC) que expira y sesión activa.
 */

/** Solo imágenes (cámara y firma): se reencodifican al guardar. PDF ya no se acepta (SEC-014). */
export const ALLOWED_EVIDENCE_MIME = new Set<string>(["image/jpeg", "image/png", "image/webp"]);
/** La cámara entrega JPEG ≤ 1280 px (~300 KB); 4 MB deja margen sin permitir abuso (SEC-027). */
export const MAX_EVIDENCE_BYTES = 4 * 1024 * 1024;

/** Verifica la firma binaria (magic bytes) además del MIME declarado. */
export function sniffMime(buf: Uint8Array): string | null {
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45) return "image/webp";
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return "application/pdf";
  return null;
}

const driver = () => (process.env.STORAGE_DRIVER ?? "local").toLowerCase();
// turbopackIgnore: ruta de datos en tiempo de ejecución; no debe arrastrar el proyecto al build standalone
const localDir = () => path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_LOCAL_DIR ?? "./storage");
const bucket = () => process.env.S3_BUCKET ?? "sca-evidencias";

let client: S3Client | null = null;
function s3(): S3Client {
  client ??= new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY ?? "", secretAccessKey: process.env.S3_SECRET_KEY ?? "" },
  });
  return client;
}

function localPath(key: string): string {
  const full = path.resolve(/* turbopackIgnore: true */ localDir(), key);
  if (!full.startsWith(localDir() + path.sep)) throw new Error("Ruta de evidencia inválida");
  return full;
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  if (driver() === "s3") {
    await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
    return;
  }
  const file = localPath(key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

export async function getObject(key: string): Promise<Uint8Array> {
  if (driver() === "s3") {
    const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    return await res.Body!.transformToByteArray();
  }
  return new Uint8Array(await readFile(localPath(key)));
}

/** Borra el archivo de una evidencia (retención / anonimización). No falla si ya no existe. */
export async function deleteObject(key: string): Promise<void> {
  if (driver() === "s3") {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return;
  }
  await rm(localPath(key), { force: true });
}

/**
 * Purga evidencias: borra el archivo y conserva la fila (hash, tipo, fecha) con `purgedAt`,
 * para que la bitácora siga siendo verificable (D-049).
 */
export async function purgeEvidences(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await prisma.evidence.findMany({ where: { id: { in: ids }, purgedAt: null }, select: { id: true, objectKey: true } });
  let n = 0;
  for (const r of rows) {
    try {
      await deleteObject(r.objectKey);
    } catch (e) {
      log.error("retention.delete_failed", { evidenceId: r.id, err: e });
      continue;
    }
    await prisma.evidence.update({ where: { id: r.id }, data: { purgedAt: new Date() } });
    n++;
  }
  return n;
}

// --- Decodificación y validación -------------------------------------------------

export class EvidenceError extends Error {}

/** Convierte un data URL (cámara / firma) en bytes validando tipo real y tamaño. */
export function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: ImageMime } {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new EvidenceError("Imagen inválida.");
  const bytes = new Uint8Array(Buffer.from(m[2]!, "base64"));
  if (bytes.byteLength === 0) throw new EvidenceError("La imagen está vacía.");
  if (bytes.byteLength > MAX_EVIDENCE_BYTES) throw new EvidenceError("La imagen excede 4 MB.");
  const mime = sniffMime(bytes);
  if (!mime || !ALLOWED_EVIDENCE_MIME.has(mime) || mime !== m[1]) {
    throw new EvidenceError("Tipo de archivo no permitido.");
  }
  return { bytes, mime: mime as ImageMime };
}

/**
 * Prepara una evidencia para guardarse (SEC-014): antimalware opcional sobre lo recibido y
 * reencodificación (quita EXIF/GPS y todo dato ajeno a los píxeles).
 */
export async function prepareEvidence(dataUrl: string, ctx: { uploadedById: string; kind: string }): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
  const { bytes, mime } = decodeDataUrl(dataUrl);
  try {
    await enforceQuota(ctx.uploadedById, "upload");
  } catch (e) {
    if (e instanceof QuotaError) throw new EvidenceError("Demasiadas fotografías en poco tiempo. Espera un momento e intenta de nuevo.");
    throw e;
  }
  if (malwareScanEnabled()) {
    const r = await scanBytes(bytes);
    if (r.status === "infected") {
      await raiseSecurityAlert({
        type: "MALWARE",
        severity: "HIGH",
        title: `Evidencia rechazada por el antivirus (${r.signature})`,
        details: { userId: ctx.uploadedById, kind: ctx.kind, signature: r.signature, sizeBytes: bytes.byteLength },
      });
      throw new EvidenceError("El archivo fue rechazado por el antivirus.");
    }
    if (r.status === "unavailable") {
      await raiseSecurityAlert({ type: "CONFIG", severity: "MEDIUM", title: "Antivirus de evidencias no disponible", details: { error: r.error, failOpen: malwareFailOpen() }, dedupeKey: "clamav:unavailable" });
      if (!malwareFailOpen()) throw new EvidenceError("No se pudo verificar el archivo (antivirus no disponible). Intenta de nuevo.");
    }
  }
  try {
    return await sanitizeImage(bytes, mime);
  } catch {
    throw new EvidenceError("La imagen está dañada o es demasiado grande.");
  }
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/**
 * Guarda el archivo y crea su registro `Evidence`. El archivo se escribe antes que la
 * fila: si la transacción falla queda un huérfano en disco (inofensivo), nunca una
 * fila que apunte a nada.
 */
export async function storeEvidence(
  tx: Tx,
  input: { kind: EvidenceKind; entityType: string; entityId: string; dataUrl: string; uploadedById: string; siteCode?: string },
): Promise<string> {
  const { bytes, mime } = await prepareEvidence(input.dataUrl, input);
  const site = input.siteCode ? await tx.site.findUnique({ where: { code: input.siteCode }, select: { id: true } }) : null;
  const now = new Date();
  const key = [
    input.siteCode?.toLowerCase() ?? "general",
    `${now.getUTCFullYear()}`,
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    `${input.kind.toLowerCase()}-${randomUUID()}.${EXT[mime]}`,
  ].join("/");
  await putObject(key, bytes, mime);
  const ev = await tx.evidence.create({
    data: {
      kind: input.kind,
      entityType: input.entityType,
      entityId: input.entityId,
      objectKey: key,
      mimeType: mime,
      sizeBytes: bytes.byteLength,
      siteId: site?.id ?? null,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      uploadedById: input.uploadedById,
    },
  });
  return ev.id;
}

// --- URLs firmadas ---------------------------------------------------------------

/** Llave propia para firmar URLs de evidencias (derivada, no el AUTH_SECRET directo: SEC-025). */
function signingKey(): Buffer {
  return deriveKey("evidence-url/v1");
}

/** La firma liga la URL a la evidencia, al usuario que la verá y a la expiración (SEC-014). */
function sign(id: string, viewerId: string, exp: number): string {
  return createHmac("sha256", signingKey()).update(`evidence:v2:${id}:${viewerId}:${exp}`).digest("base64url");
}

/** URL relativa firmada para `viewerId`, con expiración (S3_SIGNED_URL_TTL segundos, 300 por defecto). */
export function evidenceUrl(id: string, viewerId: string, ttlSeconds = Number(process.env.S3_SIGNED_URL_TTL ?? 300)): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `/api/evidencias/${id}?e=${exp}&s=${sign(id, viewerId, exp)}`;
}

/** Válida solo para el mismo usuario que la recibió: copiada a otra cuenta no sirve. */
export function verifyEvidenceSignature(id: string, viewerId: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(sign(id, viewerId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Usuario de la petición actual (las URLs se firman para él); null fuera de una petición. */
async function currentViewerId(): Promise<string | null> {
  try {
    const { getSessionUser } = await import("./auth/session");
    return (await getSessionUser())?.id ?? null;
  } catch {
    return null;
  }
}

/** Mapa kind → URL firmada (para el usuario de la petición) de la evidencia más reciente de una entidad. */
export async function latestEvidenceUrls(entityType: string, entityIds: string[], viewerId?: string): Promise<Map<string, Partial<Record<EvidenceKind, string>>>> {
  const out = new Map<string, Partial<Record<EvidenceKind, string>>>();
  if (entityIds.length === 0) return out;
  const viewer = viewerId ?? (await currentViewerId());
  if (!viewer) return out;
  const rows = await prisma.evidence.findMany({
    where: { entityType, entityId: { in: entityIds }, purgedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, kind: true, entityId: true },
  });
  for (const r of rows) {
    const m = out.get(r.entityId) ?? {};
    m[r.kind] ??= evidenceUrl(r.id, viewer);
    out.set(r.entityId, m);
  }
  return out;
}
