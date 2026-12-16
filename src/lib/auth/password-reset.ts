import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { deriveKey } from "@/lib/keys";
import { log } from "@/lib/log";
import { sendMailInBackground } from "@/lib/mail";
import { clearFailures, getFailures, recordFailure } from "@/lib/rate-limit";
import { checkNewPassword } from "./password-policy";
import { burnPasswordCheck, hashPassword } from "./password";
import { revokeUserSessions } from "./sessions";
import { retryAfter, type ThrottleRule } from "./throttle";

/**
 * Recuperación de contraseña de autoservicio (SEC-011, D-S23).
 * - La solicitud responde siempre lo mismo (no revela si la cuenta existe) y está limitada
 *   por IP y por cuenta.
 * - El token (256 bits) solo viaja en el enlace del correo; en la BD queda su HMAC. Vale 15
 *   minutos y una sola vez; pedir uno nuevo invalida los anteriores.
 * - Al cambiarla se cierran todas las sesiones, se limpian los bloqueos y se avisa por correo.
 *   El segundo factor sigue exigiéndose al entrar: el correo solo no basta para tomar la cuenta.
 */
export const RESET_TTL_MS = 15 * 60_000;
export const RESET_PATH = "/recuperar";
const RULE_IP: ThrottleRule = { threshold: 5, baseSeconds: 60, maxSeconds: 60 * 60, windowSeconds: 60 * 60 };
const RULE_ACCOUNT: ThrottleRule = { threshold: 3, baseSeconds: 5 * 60, maxSeconds: 60 * 60, windowSeconds: 60 * 60 };
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export const GENERIC_REQUEST_MESSAGE =
  "Si los datos corresponden a una cuenta activa con correo registrado, te enviamos un enlace para crear una contraseña nueva. Vence en 15 minutos.";

function tokenHash(token: string): string {
  return createHmac("sha256", deriveKey("password-reset/v1")).update(token).digest("base64url");
}

function appUrl(): string {
  return (process.env.APP_URL || process.env.AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Para pruebas: genera el enlace sin enviar correo. */
export type ResetRequestResult = { status: "sent" | "ignored" | "throttled"; token?: string };

/**
 * Pide el enlace para `identifier` (usuario o correo). El llamador siempre muestra
 * `GENERIC_REQUEST_MESSAGE` salvo `throttled`.
 */
export async function requestPasswordReset(identifier: string, ctx: { ip: string | null; userAgent: string | null }, now = Date.now()): Promise<ResetRequestResult> {
  const id = identifier.trim().toLowerCase().slice(0, 254);
  const ipKey = `pwreset:ip:${ctx.ip ?? "?"}`;
  const ipF = await getFailures(ipKey);
  if (retryAfter(ipF, RULE_IP, now) > 0) return { status: "throttled" };
  await recordFailure(ipKey, RULE_IP.windowSeconds, now); // cada solicitud cuenta

  const user = id
    ? await prisma.user.findFirst({ where: { OR: [{ username: id }, { email: { equals: id, mode: "insensitive" } }], deletedAt: null }, select: { id: true, email: true, name: true, active: true } })
    : null;
  const token = randomBytes(32).toString("base64url");
  const hash = tokenHash(token); // se calcula siempre (tiempo similar exista o no)

  if (!user || !user.active || !user.email || user.email.endsWith(".invalid")) {
    await burnPasswordCheck(token);
    await writeAudit({ userId: null, action: "PASSWORD_RESET_REQUEST", entityType: "User", entityId: null, after: { matched: false }, ip: ctx.ip, userAgent: ctx.userAgent });
    return { status: "ignored" };
  }
  const accKey = `pwreset:user:${user.id}`;
  const accF = await getFailures(accKey);
  if (retryAfter(accF, RULE_ACCOUNT, now) > 0) {
    // Mismo mensaje genérico para quien pide: no confirma que la cuenta existe
    await writeAudit({ userId: user.id, action: "PASSWORD_RESET_REQUEST", entityType: "User", entityId: user.id, after: { throttled: true }, ip: ctx.ip, userAgent: ctx.userAgent });
    return { status: "ignored" };
  }
  await recordFailure(accKey, RULE_ACCOUNT.windowSeconds, now);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date(now) } }); // solo vale el último
    await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash: hash, expiresAt: new Date(now + RESET_TTL_MS), ip: ctx.ip } });
    await writeAudit({ userId: user.id, action: "PASSWORD_RESET_REQUEST", entityType: "User", entityId: user.id, after: { matched: true }, ip: ctx.ip, userAgent: ctx.userAgent }, tx);
  });
  const link = `${appUrl()}${RESET_PATH}/${token}`;
  sendMailInBackground({
    to: user.email,
    subject: "SCA · Restablecer tu contraseña",
    text: [
      `Hola ${user.name}:`,
      "",
      "Recibimos una solicitud para crear una contraseña nueva en el Sistema de Control de Accesos.",
      `Abre este enlace (vence en 15 minutos y solo funciona una vez):`,
      link,
      "",
      "Si no la pediste, ignora este correo: tu contraseña no cambia. Si recibes varios sin haberlos pedido, avisa al área de seguridad.",
    ].join("\n"),
  });
  return { status: "sent", token };
}

type TokenRow = { id: string; userId: string; user: { id: string; username: string; email: string; name: string; active: boolean } };

async function findValidToken(token: string, now: number): Promise<TokenRow | null> {
  if (!TOKEN_FORMAT.test(token)) return null;
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: tokenHash(token) },
    select: { id: true, userId: true, usedAt: true, expiresAt: true, user: { select: { id: true, username: true, email: true, name: true, active: true } } },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= now || !row.user.active) return null;
  return row;
}

/** ¿El enlace sigue vigente? (para pintar el formulario o el aviso de vencido). */
export async function isResetTokenValid(token: string, now = Date.now()): Promise<boolean> {
  return !!(await findValidToken(token, now));
}

export type ResetResult = { ok: true } | { ok: false; error: string; expired?: boolean };

export async function resetPassword(token: string, newPassword: string, ctx: { ip: string | null; userAgent: string | null }, now = Date.now()): Promise<ResetResult> {
  const row = await findValidToken(token, now);
  if (!row) return { ok: false, expired: true, error: "El enlace venció o ya se usó. Pide uno nuevo." };
  const issue = await checkNewPassword(newPassword, { username: row.user.username, email: row.user.email, name: row.user.name });
  if (issue) return { ok: false, error: issue };
  const hash = await hashPassword(newPassword);
  const done = await prisma.$transaction(async (tx) => {
    // Consumo atómico: dos envíos simultáneos del mismo enlace no pasan ambos
    const used = await tx.passwordResetToken.updateMany({ where: { id: row.id, usedAt: null, expiresAt: { gt: new Date(now) } }, data: { usedAt: new Date(now) } });
    if (used.count !== 1) return false;
    await tx.user.update({ where: { id: row.userId }, data: { passwordHash: hash, passwordChangedAt: new Date(now), failedLoginCount: 0, lockedUntil: null } });
    await writeAudit({ userId: row.userId, action: "PASSWORD_RESET", entityType: "User", entityId: row.userId, ip: ctx.ip, userAgent: ctx.userAgent }, tx);
    return true;
  });
  if (!done) return { ok: false, expired: true, error: "El enlace venció o ya se usó. Pide uno nuevo." };
  const closed = await revokeUserSessions(row.userId, "password_change");
  await Promise.all([clearFailures(`login:user:${row.user.username}`), clearFailures(`pwreset:user:${row.userId}`)]);
  log.info("auth.password_reset", { userId: row.userId, sessionsClosed: closed });
  sendMailInBackground({
    to: row.user.email,
    subject: "SCA · Tu contraseña cambió",
    text: [
      `Hola ${row.user.name}:`,
      "",
      `Tu contraseña del Sistema de Control de Accesos se cambió el ${new Date(now).toISOString().replace("T", " ").slice(0, 16)} UTC y se cerraron tus sesiones abiertas.`,
      "Si no fuiste tú, avisa de inmediato al área de seguridad.",
    ].join("\n"),
  });
  return { ok: true };
}
