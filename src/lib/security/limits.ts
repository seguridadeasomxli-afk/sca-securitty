import "server-only";
import { NextResponse } from "next/server";
import { rateLimit, onceWithin } from "@/lib/rate-limit";
import { raiseSecurityAlert } from "./alerts";
import { QuotaError } from "./limits-core";

export { QuotaError, bodyLimitFor, BODY_LIMITS } from "./limits-core";

/**
 * Cuotas por usuario y tipo de operación (SEC-027, D-S21). Ventana fija en Redis (memoria si no
 * hay Redis). Holgadas para la operación real en hora pico; frenan scripts y abuso de una cuenta.
 */
export const QUOTAS = {
  /** Búsquedas y escaneos de caseta (autocompletar, QR, placas, licencias). */
  search: { limit: 120, windowSeconds: 60 },
  /** Registros de caseta (entradas, salidas, carga, vehículos). */
  write: { limit: 60, windowSeconds: 60 },
  /** Evidencias guardadas por usuario (fotos, firmas). */
  upload: { limit: 400, windowSeconds: 60 * 60 },
  /** Exportaciones (Excel/PDF, bitácora firmada, ARCO). */
  export: { limit: 20, windowSeconds: 60 * 60 },
  /** Sincronización de la cola sin conexión (por tableta). */
  sync: { limit: 120, windowSeconds: 60 },
} as const;

export type QuotaName = keyof typeof QUOTAS;

/** Consume una unidad de la cuota; lanza `QuotaError` si se agotó. */
export async function enforceQuota(subject: string, name: QuotaName): Promise<void> {
  const q = QUOTAS[name];
  const r = await rateLimit(`quota:${name}:${subject}`, q.limit, q.windowSeconds);
  if (r.allowed) return;
  if (name === "export" && (await onceWithin(`quota-alert:${name}:${subject}`, q.windowSeconds))) {
    await raiseSecurityAlert({
      type: "MASS_EXPORT",
      severity: "HIGH",
      title: "Exportaciones por encima de la cuota",
      details: { userId: subject, limit: q.limit, windowSeconds: q.windowSeconds },
      dedupeKey: `quota:export:${subject}`,
    });
  }
  throw new QuotaError(r.retryAfterSeconds);
}

/** Para route handlers: `null` si hay cuota; si no, 429 con `Retry-After`. */
export async function quotaResponse(subject: string, name: QuotaName): Promise<Response | null> {
  try {
    await enforceQuota(subject, name);
    return null;
  } catch (e) {
    if (!(e instanceof QuotaError)) throw e;
    return NextResponse.json({ error: e.message }, { status: 429, headers: { "Retry-After": String(e.retryAfterSeconds) } });
  }
}

/**
 * Lee el cuerpo sin pasar de `maxBytes` (no confía en Content-Length: corta el flujo).
 * Devuelve `null` si excede.
 */
export async function readBodyLimited(req: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
