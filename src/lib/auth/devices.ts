import { createHmac, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { deriveKey } from "@/lib/keys";
import { deviceLoginMessage, signedRequestMessage } from "@/lib/offline/device-messages";

export { deviceLoginMessage, signedRequestMessage };
export { hashPin, pinProblem, PIN_MAX_FAILURES, verifyPin } from "./pin";

/**
 * Tabletas de caseta registradas (SEC-005/SEC-022, D-S01, D-S03, D-S15).
 *
 * - Al registrarla, el navegador genera un par ECDSA P-256 **no extraíble** y solo envía la
 *   pública. Toda prueba de "esta es la tableta" es una firma sobre un reto o sobre la
 *   petición: copiar cookies o el id del dispositivo no basta.
 * - El oficial entra con PIN de 6 dígitos (o contraseña) solo desde una tableta registrada.
 * - Se registran los cortes de conexión de cada tableta para aceptar horas de captura
 *   retrasadas únicamente si ocurrieron dentro de un corte real.
 */

export const DEVICE_CHALLENGE_TTL_MS = 2 * 60_000;
/** Sin contacto por más de esto se considera corte de conexión. */
export const OUTAGE_GAP_MS = 3 * 60_000;
/** Retrasos menores no exigen corte registrado (red intermitente, reintento inmediato). */
export const SYNC_GRACE_MS = 2 * 60_000;
/** Retraso que dispara revisión del supervisor (D-S03). */
export const SYNC_REVIEW_MS = 15 * 60_000;
/** Firma de peticiones de sincronización: ventana de reloj aceptada. */
export const SIGNED_REQUEST_SKEW_MS = 5 * 60_000;

export const publicJwkSchema = z
  .object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: z.string().min(40).max(64), y: z.string().min(40).max(64) })
  .strip();

export type ActiveDevice = { id: string; name: string; checkpointId: string; siteId: string; publicKey: JsonWebKey };

/** Tableta registrada, no revocada ni dada de baja. */
export async function activeDevice(id: string | null | undefined): Promise<ActiveDevice | null> {
  if (!id || id.length > 40) return null;
  const d = await prisma.device.findFirst({
    where: { id, deletedAt: null, active: true, revokedAt: null, enrolledAt: { not: null } },
    select: { id: true, name: true, checkpointId: true, publicKey: true, checkpoint: { select: { siteId: true, active: true, deletedAt: true } } },
  });
  if (!d || !d.publicKey || !d.checkpoint.active || d.checkpoint.deletedAt) return null;
  const jwk = publicJwkSchema.safeParse(d.publicKey);
  if (!jwk.success) return null;
  return { id: d.id, name: d.name, checkpointId: d.checkpointId, siteId: d.checkpoint.siteId, publicKey: jwk.data };
}

/** Verifica una firma ECDSA P-256/SHA-256 en formato IEEE P1363 (la de WebCrypto). */
export function verifyDeviceSignature(publicKey: JsonWebKey, data: string | Buffer, signatureB64url: string): boolean {
  try {
    const sig = Buffer.from(signatureB64url, "base64url");
    if (sig.length !== 64) return false;
    const key = createPublicKey({ key: publicKey, format: "jwk" });
    return verify("sha256", typeof data === "string" ? Buffer.from(data, "utf8") : data, { key, dsaEncoding: "ieee-p1363" }, sig);
  } catch {
    return false;
  }
}

/** Reto de un solo uso para iniciar sesión desde una tableta. */
export async function createDeviceChallenge(deviceId: string): Promise<{ challengeId: string; challenge: string }> {
  // No revela si el id existe: siempre se responde con un reto (el inicio de sesión fallará)
  const challenge = randomBytes(32).toString("base64url");
  const device = await activeDevice(deviceId);
  const row = await prisma.authChallenge.create({
    data: { purpose: "device-login", userId: device ? `device:${device.id}` : "device:none", challenge, expiresAt: new Date(Date.now() + DEVICE_CHALLENGE_TTL_MS) },
  });
  await prisma.authChallenge.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return { challengeId: row.id, challenge };
}

/**
 * Comprueba la prueba de posesión de la tableta y consume el reto (un solo uso, aunque
 * falle). Devuelve la tableta o null.
 */
export async function verifyDeviceProof(input: { deviceId?: string; challengeId?: string; signature?: string }, now = Date.now()): Promise<ActiveDevice | null> {
  const { deviceId, challengeId, signature } = input;
  if (!deviceId || !challengeId || !signature) return null;
  if (challengeId.length > 64 || deviceId.length > 40) return null;
  const row = await prisma.authChallenge.findUnique({ where: { id: challengeId } });
  if (!row) return null;
  // Consumo atómico: solo la primera petición que lo borra puede usarlo
  const del = await prisma.authChallenge.deleteMany({ where: { id: challengeId } });
  if (del.count !== 1) return null;
  if (row.purpose !== "device-login" || row.userId !== `device:${deviceId}` || row.expiresAt.getTime() <= now) return null;
  const device = await activeDevice(deviceId);
  if (!device) return null;
  return verifyDeviceSignature(device.publicKey, deviceLoginMessage(deviceId, challengeId, row.challenge), signature) ? device : null;
}

/** Verifica la firma de una petición de la tableta (sync). */
export function verifySignedRequest(device: ActiveDevice, h: { get(name: string): string | null }, method: string, path: string, body: string, now = Date.now()): boolean {
  const id = h.get("x-sca-device");
  const ts = h.get("x-sca-ts");
  const sig = h.get("x-sca-signature");
  if (id !== device.id || !ts || !sig || !/^\d{13}$/.test(ts)) return false;
  if (Math.abs(now - Number(ts)) > SIGNED_REQUEST_SKEW_MS) return false;
  return verifyDeviceSignature(device.publicKey, signedRequestMessage(device.id, ts, method, path, body), sig);
}

// --- Llave de la cola sin conexión --------------------------------------------------------

/**
 * Llave AES-256 de la cola cifrada de la tableta para un usuario. Se deriva en el servidor,
 * así que borrarla del navegador al salir no pierde la cola: al volver a entrar el mismo
 * oficial en la misma tableta se obtiene la misma llave.
 */
export function offlineQueueKey(userId: string, deviceId: string): Buffer {
  return createHmac("sha256", deriveKey("offline-queue/v1")).update(`${userId}:${deviceId}`).digest();
}

// --- Contacto y cortes de conexión --------------------------------------------------------

/**
 * Marca contacto de la tableta. Si estuvo más de OUTAGE_GAP_MS sin contacto, guarda el corte.
 * Se llama desde el latido de la caseta y antes de aplicar una sincronización.
 */
export async function markDeviceSeen(deviceId: string, now = Date.now()): Promise<void> {
  const d = await prisma.device.findUnique({ where: { id: deviceId }, select: { lastSeenAt: true } });
  if (!d) return;
  const last = d.lastSeenAt?.getTime();
  if (last && now - last > OUTAGE_GAP_MS) {
    await prisma.deviceOutage.create({ data: { deviceId, startedAt: new Date(last), endedAt: new Date(now) } });
  }
  if (!last || now - last > 20_000) await prisma.device.update({ where: { id: deviceId }, data: { lastSeenAt: new Date(now) } });
}

/** true si `capturedAt` cae dentro de un corte registrado de la tableta (con 1 min de tolerancia). */
export async function capturedDuringOutage(deviceId: string, capturedAt: Date): Promise<boolean> {
  const t = capturedAt.getTime();
  const hit = await prisma.deviceOutage.findFirst({
    where: { deviceId, startedAt: { lte: new Date(t + 60_000) }, endedAt: { gte: new Date(t - 60_000) } },
    select: { id: true },
  });
  return !!hit;
}
