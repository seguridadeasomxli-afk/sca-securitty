import { headers } from "next/headers";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
}

/** IP, user-agent e identificador de dispositivo de la petición actual (si existe). */
export async function getRequestMeta(): Promise<RequestMeta> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return {
      ip: forwarded || h.get("x-real-ip") || null,
      userAgent: h.get("user-agent")?.slice(0, 500) ?? null,
      deviceId: h.get("x-device-id")?.slice(0, 100) ?? null,
    };
  } catch {
    // Fuera de una petición (seed, jobs)
    return { ip: null, userAgent: null, deviceId: null };
  }
}
