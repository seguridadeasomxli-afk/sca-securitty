"use server";
import { redirect } from "next/navigation";
import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { getCurrentUser } from "./session";
import { reauthenticate, REAUTH_PATH, safeNext } from "./reauth";

export interface ConfirmState {
  error?: string;
}

function destination(next: string, back: string): string {
  // Una descarga (/api/...) no navega: se pasa por la pantalla «listo» que la dispara y ofrece volver
  if (next.startsWith("/api/")) return `${REAUTH_PATH}?${new URLSearchParams({ listo: "1", next, volver: back })}`;
  return next;
}

/** null = no se usó passkey; undefined = respuesta mal formada. */
function parseAssertion(raw: string): AuthenticationResponseJSON | null | undefined {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as AuthenticationResponseJSON) : undefined;
  } catch {
    return undefined;
  }
}

/** Confirmación con contraseña (+ código TOTP o de recuperación) o con passkey (SEC-021). */
export async function confirmIdentityAction(_prev: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const next = safeNext(String(formData.get("next") ?? "/"));
  const back = safeNext(String(formData.get("volver") ?? ""), "/");
  const assertion = parseAssertion(String(formData.get("webauthn") ?? ""));
  if (assertion === undefined) return { error: "No se pudo usar la passkey. Intenta de nuevo." };
  const r = assertion
    ? await reauthenticate(user, { method: "passkey", challengeId: String(formData.get("challengeId") ?? ""), response: assertion })
    : await reauthenticate(user, { method: "password", password: String(formData.get("password") ?? ""), code: String(formData.get("code") ?? "") });
  if (!r.ok) {
    if (r.revoked) redirect("/login?motivo=reautenticacion");
    return { error: r.error };
  }
  redirect(destination(next, back));
}
