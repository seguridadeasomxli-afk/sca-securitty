import { headers } from "next/headers";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
}

/**
 * IP del cliente. Se toma el ÚLTIMO elemento de X-Forwarded-For: lo agrega el proxy de
 * confianza inmediato (Caddy), mientras que los anteriores los puede inventar el cliente
 * para evadir los límites por IP (SEC-010).
 */
export function clientIpFromHeaders(h: { get(name: string): string | null }): string | null {
  const parts = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return (parts.at(-1) || h.get("x-real-ip") || "").slice(0, 64) || null;
}

/** IP, user-agent e identificador de dispositivo de la petición actual (si existe). */
export async function getRequestMeta(): Promise<RequestMeta> {
  try {
    const h = await headers();
    return {
      ip: clientIpFromHeaders(h),
      userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
      deviceId: h.get("x-device-id")?.slice(0, 100) ?? null,
    };
  } catch {
    // Fuera de una petición (seed, jobs)
    return { ip: null, userAgent: null, deviceId: null };
  }
}
