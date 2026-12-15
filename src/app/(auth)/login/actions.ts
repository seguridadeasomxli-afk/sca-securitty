"use server";
import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth/auth";
import type { MfaMethod } from "@/lib/auth/login";

export interface LoginState {
  error?: string;
  info?: string;
  /** Métodos de segundo factor disponibles (paso 2). */
  mfaMethods?: MfaMethod[];
  username?: string;
}

const MESSAGES: Record<string, string> = {
  // Mensaje genérico: no revela si el usuario existe, está inactivo o bloqueado (SEC-009)
  invalid: "Usuario o contraseña incorrectos.",
  mfa_invalid: "El código o la llave no son válidos, o el código ya se usó. Intenta de nuevo.",
  device_required: "Los oficiales de caseta solo pueden iniciar sesión desde una tableta registrada de su sitio. Pide a tu supervisor que registre esta tableta.",
  rate_limited: "Demasiados intentos fallidos. Espera unos minutos antes de volver a intentar o pide ayuda a tu supervisor.",
};

const METHODS = new Set<MfaMethod>(["totp", "webauthn", "recovery"]);

function parseMethods(raw: string | undefined): MfaMethod[] {
  return (raw ?? "").split(",").filter((m): m is MfaMethod => METHODS.has(m as MfaMethod));
}

/** Solo en la demo local (SCA_DEMO_HINTS=1, nunca en producción): muestra el código del secreto ficticio. */
async function demoHint(): Promise<string> {
  if (process.env.NODE_ENV === "production" || process.env.SCA_DEMO_HINTS !== "1") return "";
  const { currentTotp } = await import("@/lib/auth/totp");
  const { DEMO_TOTP_SECRET } = await import("../../../../prisma/seed/demo-credentials");
  return ` Demo: el código de los usuarios de ejemplo ahora es ${currentTotp(DEMO_TOTP_SECRET)} (también con npm run demo:codigo).`;
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "");
  const callbackUrl = String(formData.get("callbackUrl") ?? "/");
  // Solo rutas internas para evitar redirecciones abiertas
  const redirectTo = callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/";
  const field = (k: string) => String(formData.get(k) ?? "");
  try {
    await signIn("credentials", {
      username,
      password: field("password"),
      totp: field("totp"),
      recovery: field("recovery"),
      webauthn: field("webauthn"),
      challengeId: field("challengeId"),
      deviceId: field("deviceId"),
      deviceChallengeId: field("deviceChallengeId"),
      deviceSignature: field("deviceSignature"),
      redirectTo,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      const [code = "invalid", methods] = ((error as AuthError & { code?: string }).code ?? "invalid").split(":");
      if (code === "mfa_required") {
        return { info: `Confirma tu identidad con tu segundo factor.${await demoHint()}`, mfaMethods: parseMethods(methods), username };
      }
      if (code === "mfa_invalid") {
        return { error: MESSAGES.mfa_invalid, mfaMethods: parseMethods(field("mfaMethods")), username };
      }
      return { error: MESSAGES[code] ?? MESSAGES.invalid, username };
    }
    throw error; // redirección de éxito
  }
}
