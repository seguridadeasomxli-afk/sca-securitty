import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * Sesiones del lado del servidor (SEC-006). El JWT de Auth.js solo transporta el id de
 * sesión (`sid`); cada petición valida aquí que siga vigente. Así cerrar sesión, cambiar la
 * contraseña o una revocación del administrador invalidan de verdad un token robado.
 */
export const ABSOLUTE_SESSION_MS = 12 * 60 * 60_000; // D-S02: duración del turno, sin renovación
const TOUCH_EVERY_MS = 60_000;

export type RevokeReason = "logout" | "idle" | "expired" | "password_change" | "admin" | "user" | "role_change" | "deactivated" | "reset2fa" | "device_revoked" | "pin_reset" | "reauth_failed";

export async function createSession(input: {
  userId: string;
  idleMinutes: number;
  ip: string | null;
  userAgent: string | null;
  mfaMethod: string;
  deviceId?: string | null;
}): Promise<{ sid: string; expiresAt: Date }> {
  const sid = randomBytes(32).toString("base64url");
  const now = Date.now();
  const expiresAt = new Date(now + ABSOLUTE_SESSION_MS);
  await prisma.userSession.create({
    data: { id: sid, userId: input.userId, idleMinutes: input.idleMinutes, ip: input.ip, userAgent: input.userAgent, mfaMethod: input.mfaMethod, deviceId: input.deviceId ?? null, expiresAt, reauthAt: new Date(now) },
  });
  // Limpieza oportunista de sesiones viejas del mismo usuario
  await prisma.userSession.deleteMany({ where: { userId: input.userId, expiresAt: { lt: new Date(now - 30 * 24 * 60 * 60_000) } } });
  return { sid, expiresAt };
}

/**
 * true si la sesión existe, es del usuario, no fue revocada, no venció (12 h absolutas) y no
 * excedió la inactividad de su rol. Actualiza `lastSeenAt` como máximo una vez por minuto.
 */
export async function validateSession(sid: string | undefined, userId: string, now = Date.now()): Promise<boolean> {
  return !!(await checkSession(sid, userId, now));
}

/**
 * Igual que validateSession pero devuelve la sesión (con su tableta). `touch: false` para
 * peticiones automáticas (latido de la caseta) que no deben contar como actividad.
 */
export async function checkSession(sid: string | undefined, userId: string, now = Date.now(), opts: { touch?: boolean } = {}): Promise<{ id: string; deviceId: string | null; reauthAt: Date | null } | null> {
  if (!sid) return null;
  const s = await prisma.userSession.findUnique({ where: { id: sid } });
  if (!s || s.userId !== userId || s.revokedAt) return null;
  if (s.expiresAt.getTime() <= now) {
    await revokeSession(sid, "expired");
    return null;
  }
  // Margen de 1 min porque lastSeenAt se actualiza como máximo cada minuto
  if (now - s.lastSeenAt.getTime() > s.idleMinutes * 60_000 + TOUCH_EVERY_MS) {
    await revokeSession(sid, "idle");
    return null;
  }
  if (opts.touch !== false && now - s.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await prisma.userSession.updateMany({ where: { id: sid, revokedAt: null }, data: { lastSeenAt: new Date(now) } });
  }
  return { id: s.id, deviceId: s.deviceId, reauthAt: s.reauthAt };
}

/** Revoca las sesiones abiertas desde una tableta (al revocarla). */
export async function revokeDeviceSessions(deviceId: string): Promise<number> {
  const r = await prisma.userSession.updateMany({ where: { deviceId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "device_revoked" } });
  return r.count;
}

export async function revokeSession(sid: string, reason: RevokeReason): Promise<void> {
  await prisma.userSession.updateMany({ where: { id: sid, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}

/** Revoca todas las sesiones activas del usuario (salvo `exceptSid`). Devuelve cuántas. */
export async function revokeUserSessions(userId: string, reason: RevokeReason, exceptSid?: string): Promise<number> {
  const r = await prisma.userSession.updateMany({
    where: { userId, revokedAt: null, ...(exceptSid ? { id: { not: exceptSid } } : {}) },
    data: { revokedAt: new Date(), revokedReason: reason },
  });
  return r.count;
}

export async function activeSessions(userId: string, now = new Date()) {
  return prisma.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { lastSeenAt: "desc" },
  });
}
