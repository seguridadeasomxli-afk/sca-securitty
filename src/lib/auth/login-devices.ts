import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { deriveKey } from "@/lib/keys";
import { log } from "@/lib/log";
import { sendMailInBackground } from "@/lib/mail";

/**
 * Aviso de inicio de sesión desde un equipo nuevo (SEC-026, D-S23). Cada navegador recibe una
 * cookie aleatoria de larga duración; por usuario se guarda su HMAC. Si al entrar la cookie no
 * corresponde a un equipo conocido de ese usuario, se registra, se audita y se avisa por correo
 * y en sus notificaciones. El primer equipo de cada cuenta no avisa (alta o primera vez tras
 * activar la función).
 */
export const KNOWN_DEVICE_COOKIE = "sca_kd";
const KEY_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60; // máximo que aceptan los navegadores

function keyHash(userId: string, key: string): string {
  return createHmac("sha256", deriveKey("known-device/v1")).update(`${userId}:${key}`).digest("base64url");
}

export function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** «Chrome en Windows», para el aviso (sin versión ni detalles). */
export function describeUserAgent(ua: string | null): string {
  if (!ua) return "un navegador desconocido";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "un navegador";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "un sistema desconocido";
  return `${browser} en ${os}`;
}

export interface LoginDeviceResult {
  isNew: boolean;
  notified: boolean;
  /** Valor de la cookie a fijar (nuevo o el mismo). */
  cookieValue: string;
}

export async function noteLoginDevice(
  user: { id: string; name: string; email: string },
  ctx: { cookieHeader: string | null; ip: string | null; userAgent: string | null; now?: number },
): Promise<LoginDeviceResult> {
  const now = new Date(ctx.now ?? Date.now());
  const raw = readCookie(ctx.cookieHeader, KNOWN_DEVICE_COOKIE);
  const key = raw && KEY_FORMAT.test(raw) ? raw : randomBytes(32).toString("base64url");
  const hash = keyHash(user.id, key);
  const known = await prisma.knownLoginDevice.findUnique({ where: { userId_keyHash: { userId: user.id, keyHash: hash } }, select: { id: true } });
  if (known) {
    await prisma.knownLoginDevice.update({ where: { id: known.id }, data: { lastSeenAt: now, ip: ctx.ip } });
    return { isNew: false, notified: false, cookieValue: key };
  }
  const previous = await prisma.knownLoginDevice.count({ where: { userId: user.id } });
  await prisma.knownLoginDevice.create({ data: { userId: user.id, keyHash: hash, userAgent: ctx.userAgent?.slice(0, 300) ?? null, ip: ctx.ip, firstSeenAt: now, lastSeenAt: now } });
  const notify = previous > 0;
  const what = describeUserAgent(ctx.userAgent);
  await writeAudit({ userId: user.id, action: "NEW_DEVICE_LOGIN", entityType: "User", entityId: user.id, after: { device: what, notified: notify }, ip: ctx.ip, userAgent: ctx.userAgent });
  if (notify) {
    const when = now.toISOString().replace("T", " ").slice(0, 16);
    await prisma.notification.create({
      data: { userId: user.id, title: "Inicio de sesión desde un equipo nuevo", body: `${what}${ctx.ip ? ` (IP ${ctx.ip})` : ""} · ${when} UTC. Si no fuiste tú, cambia tu contraseña y avisa a seguridad.`, link: "/perfil" },
    });
    sendMailInBackground({
      to: user.email,
      subject: "SCA · Inicio de sesión desde un equipo nuevo",
      text: [
        `Hola ${user.name}:`,
        "",
        `Se inició sesión en tu cuenta del Sistema de Control de Accesos desde ${what}${ctx.ip ? ` (IP ${ctx.ip})` : ""} el ${when} UTC.`,
        "",
        "Si fuiste tú, no tienes que hacer nada.",
        "Si no fuiste tú: entra a Mi perfil → Sesiones, cierra las demás sesiones, cambia tu contraseña y avisa al área de seguridad.",
      ].join("\n"),
    });
    log.info("auth.new_device_login", { userId: user.id, device: what });
  }
  return { isNew: true, notified: notify, cookieValue: key };
}

/** Fija la cookie del equipo (solo dentro de una petición con respuesta, p. ej. la acción de login). */
export async function setKnownDeviceCookie(value: string): Promise<void> {
  try {
    const { cookies } = await import("next/headers");
    (await cookies()).set(KNOWN_DEVICE_COOKIE, value, {
      httpOnly: true,
      sameSite: "lax",
      secure: (process.env.AUTH_URL ?? process.env.APP_URL ?? "").startsWith("https://"),
      maxAge: MAX_AGE_SECONDS,
      path: "/",
    });
  } catch {
    /* fuera de una petición (pruebas) */
  }
}
