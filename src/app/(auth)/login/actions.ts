"use server";
import { AuthError } from "next-auth";
import { signIn } from "@/lib/auth/auth";

export interface LoginState {
  error?: string;
  needsTotp?: boolean;
  username?: string;
}

const MESSAGES: Record<string, string> = {
  // Mensaje genérico: no revela si el usuario existe, está inactivo o bloqueado (SEC-009)
  invalid: "Usuario o contraseña incorrectos.",
  totp_required: "Ingresa el código de 6 dígitos de tu aplicación de autenticación.",
  totp_invalid: "El código de verificación es incorrecto o expiró.",
  rate_limited: "Demasiados intentos fallidos. Espera unos minutos antes de volver a intentar o pide ayuda a tu supervisor.",
};

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const username = String(formData.get("username") ?? "");
  const callbackUrl = String(formData.get("callbackUrl") ?? "/");
  // Solo rutas internas para evitar redirecciones abiertas
  const redirectTo = callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/";
  try {
    await signIn("credentials", {
      username,
      password: String(formData.get("password") ?? ""),
      totp: String(formData.get("totp") ?? ""),
      redirectTo,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      const code = (error as AuthError & { code?: string }).code ?? "invalid";
      return {
        error: MESSAGES[code] ?? MESSAGES.invalid,
        needsTotp: code === "totp_required" || code === "totp_invalid",
        username,
      };
    }
    throw error; // redirección de éxito
  }
}
