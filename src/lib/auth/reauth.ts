import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { clearFailures, getFailures, recordFailure } from "@/lib/rate-limit";
import { raiseSecurityAlert } from "@/lib/security/alerts";
import type { CurrentUser } from "./load-user";
import { consumeRecoveryCode, consumeTotp, mfaStatus, webauthnVerifyLogin } from "./mfa";
import { verifyPassword } from "./password";
import { revokeSession } from "./sessions";
import { retryAfter, type ThrottleRule } from "./throttle";

/**
 * Reautenticación para acciones sensibles (SEC-021, D-S19). Una sesión «confirmó su identidad»
 * al iniciar sesión o al pasar por /seguridad/confirmar; esa confirmación vale 15 minutos.
 * Sin ella, la acción redirige a confirmar y luego regresa a donde estaba el usuario.
 */
export const REAUTH_WINDOW_MS = 15 * 60_000;
export const REAUTH_PATH = "/seguridad/confirmar";

/** Fallos de reautenticación: espera progresiva desde el 3.º; al 6.º se cierra la sesión. */
export const REAUTH_RULE: ThrottleRule = { threshold: 3, baseSeconds: 30, maxSeconds: 15 * 60, windowSeconds: 60 * 60 };
export const REAUTH_REVOKE_AFTER = 6;

export function hasRecentAuth(user: Pick<CurrentUser, "reauthAt">, now = Date.now()): boolean {
  return !!user.reauthAt && now - user.reauthAt.getTime() <= REAUTH_WINDOW_MS;
}

/** Solo rutas internas relativas (evita redirecciones abiertas). */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

/** Página de origen de una Server Action (Referer del mismo origen), para volver tras confirmar. */
async function currentPage(): Promise<string> {
  const h = await headers();
  const ref = h.get("referer");
  const host = h.get("host");
  if (ref && host) {
    try {
      const u = new URL(ref);
      if (u.host === host) return u.pathname + u.search;
    } catch {
      /* referer inválido */
    }
  }
  return "/";
}

export function confirmUrl(next: string, back?: string): string {
  const q = new URLSearchParams({ next: safeNext(next) });
  if (back) q.set("volver", safeNext(back));
  return `${REAUTH_PATH}?${q}`;
}

/**
 * Exige confirmación reciente. En Server Actions y páginas redirige a confirmar (y de vuelta a
 * `next`, por omisión la página desde la que se envió la acción).
 */
export async function requireRecentAuth(user: CurrentUser, next?: string): Promise<void> {
  if (hasRecentAuth(user)) return;
  redirect(confirmUrl(next ?? (await currentPage())));
}

/** Para route handlers de descarga: respuesta de redirección a confirmar, o null si vale. */
export function recentAuthRedirect(user: CurrentUser, request: Request): Response | null {
  if (hasRecentAuth(user)) return null;
  const u = new URL(request.url);
  const ref = request.headers.get("referer");
  let back: string | undefined;
  try {
    if (ref && new URL(ref).host === u.host) back = new URL(ref).pathname + new URL(ref).search;
  } catch {
    /* sin página de origen */
  }
  return Response.redirect(new URL(confirmUrl(u.pathname + u.search, back), u.origin), 303);
}

export type ReauthInput =
  | { method: "password"; password: string; code?: string }
  | { method: "passkey"; challengeId: string; response: AuthenticationResponseJSON };

export type ReauthResult = { ok: true } | { ok: false; error: string; revoked?: boolean };

/** Qué pide la pantalla de confirmación a este usuario. */
export async function reauthRequirements(userId: string): Promise<{ code: boolean; passkey: boolean }> {
  const s = await mfaStatus(userId);
  return { code: s.totp || s.recoveryRemaining > 0, passkey: s.webauthn > 0 };
}

/**
 * Verifica la identidad del usuario de la sesión actual:
 * - passkey con verificación de usuario (posesión + biometría/PIN), o
 * - contraseña + código TOTP (o de recuperación) si tiene TOTP; solo contraseña si no tiene
 *   ningún segundo factor (roles sin MFA obligatorio).
 * Los fallos cuentan por usuario; tras 6 se cierra la sesión y se alerta (sesión robada).
 */
export async function reauthenticate(user: CurrentUser, input: ReauthInput, now = Date.now()): Promise<ReauthResult> {
  if (!user.sid) return { ok: false, error: "Sesión no válida." };
  const key = `reauth:${user.id}`;
  const f = await getFailures(key);
  const wait = retryAfter(f, REAUTH_RULE, now);
  if (wait > 0) return { ok: false, error: `Demasiados intentos. Espera ${Math.ceil(wait / 60)} min.` };

  let ok = false;
  if (input.method === "passkey") {
    ok = await webauthnVerifyLogin(user.id, input.challengeId, input.response);
  } else {
    const record = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, passwordHash: true, totpSecret: true, totpEnabled: true } });
    const status = await mfaStatus(user.id);
    const passwordOk = await verifyPassword(record.passwordHash, input.password);
    const code = (input.code ?? "").replace(/\s+/g, "");
    if (passwordOk) {
      if (status.totp) ok = /^\d{6}$/.test(code) ? await consumeTotp(record, code, now) : await consumeRecoveryCode(user.id, code);
      else if (status.webauthn > 0) ok = false; // con passkey y sin TOTP: usar la passkey
      else ok = true;
    }
  }

  if (ok) {
    await prisma.userSession.update({ where: { id: user.sid }, data: { reauthAt: new Date(now) } });
    await clearFailures(key);
    await writeAudit({ userId: user.id, action: "REAUTH", entityType: "UserSession", entityId: user.sid, after: { method: input.method } });
    return { ok: true };
  }

  const n = await recordFailure(key, REAUTH_RULE.windowSeconds, now);
  await writeAudit({ userId: user.id, action: "REAUTH_FAILED", entityType: "UserSession", entityId: user.sid, after: { method: input.method, failures: n.count } });
  if (n.count >= REAUTH_REVOKE_AFTER) {
    await revokeSession(user.sid, "reauth_failed");
    await clearFailures(key);
    await raiseSecurityAlert({
      type: "BRUTE_FORCE",
      severity: "HIGH",
      title: `Sesión cerrada por fallos al confirmar identidad: ${user.username}`,
      details: { userId: user.id, failures: n.count },
      dedupeKey: `reauth:${user.id}`,
    });
    return { ok: false, error: "Demasiados intentos fallidos: se cerró la sesión por seguridad.", revoked: true };
  }
  return { ok: false, error: "No se pudo confirmar tu identidad. Revisa los datos." };
}
