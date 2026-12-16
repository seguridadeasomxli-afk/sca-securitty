"use server";
import { headers } from "next/headers";
import { GENERIC_REQUEST_MESSAGE, requestPasswordReset, resetPassword } from "@/lib/auth/password-reset";
import { clientIpFromHeaders } from "@/lib/request-meta";

export interface ResetRequestState {
  done?: boolean;
  message?: string;
  error?: string;
}

/** Paso 1 (SEC-011): siempre el mismo mensaje, exista o no la cuenta. */
export async function requestResetAction(_prev: ResetRequestState, formData: FormData): Promise<ResetRequestState> {
  const h = await headers();
  const identifier = String(formData.get("identifier") ?? "").trim();
  if (!identifier) return { error: "Escribe tu usuario o tu correo." };
  const r = await requestPasswordReset(identifier, { ip: clientIpFromHeaders(h), userAgent: h.get("user-agent")?.slice(0, 500) ?? null });
  if (r.status === "throttled") return { error: "Demasiadas solicitudes desde este equipo. Espera unos minutos." };
  return { done: true, message: GENERIC_REQUEST_MESSAGE };
}

export interface ResetState {
  ok?: boolean;
  expired?: boolean;
  error?: string;
}

/** Paso 2: contraseña nueva con el enlace de un solo uso. */
export async function resetPasswordAction(token: string, _prev: ResetState, formData: FormData): Promise<ResetState> {
  const pw = String(formData.get("password") ?? "");
  if (pw !== String(formData.get("confirm") ?? "")) return { error: "Las contraseñas no coinciden." };
  const h = await headers();
  const r = await resetPassword(token, pw, { ip: clientIpFromHeaders(h), userAgent: h.get("user-agent")?.slice(0, 500) ?? null });
  return r.ok ? { ok: true } : { error: r.error, expired: r.expired };
}
