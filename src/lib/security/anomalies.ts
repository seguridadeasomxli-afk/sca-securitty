import "server-only";
import { NextResponse } from "next/server";
import { currentRequestId, log } from "@/lib/log";
import { onceWithin, rateLimit } from "@/lib/rate-limit";
import { canAccessSite, type ScopedUser } from "@/lib/rbac/scope";
import { raiseSecurityAlert } from "./alerts";

/**
 * Detección de anomalías (SEC-016, D-S22): cruces de sitio negados por usuario y picos globales
 * de 401/403/500. Cuentan en Redis (ventana fija) y alertan una vez por ventana.
 */

/** Intentos fuera de alcance por usuario que disparan alerta (en 10 min). */
export const CROSS_SITE_THRESHOLD = 3;
const CROSS_SITE_WINDOW = 10 * 60;

/** Picos globales por ventana de 5 min. */
export const SPIKE_THRESHOLDS = { unauthorized: 200, forbidden: 100, error: 25 } as const;
const SPIKE_WINDOW = 5 * 60;
export type SpikeKind = keyof typeof SPIKE_THRESHOLDS;

const SPIKE_LABEL: Record<SpikeKind, string> = {
  unauthorized: "respuestas 401 (sin sesión)",
  forbidden: "respuestas 403 (sin permiso)",
  error: "errores 500",
};

/**
 * `canAccessSite` que además registra la negación. Úsese cuando la entidad existe y el usuario
 * pidió un sitio fuera de su alcance (enumeración de IDs, enlaces copiados de otro sitio).
 */
export async function siteAllowed(user: ScopedUser & { id: string; username?: string }, siteId: string, context: string): Promise<boolean> {
  if (canAccessSite(user, siteId)) return true;
  await recordCrossSiteDenied(user, siteId, context);
  return false;
}

export async function recordCrossSiteDenied(user: { id: string; username?: string }, siteId: string, context: string): Promise<void> {
  try {
    log.warn("security.cross_site_denied", { requestId: await currentRequestId(), userId: user.id, siteId, context });
    const r = await rateLimit(`xsite:${user.id}`, CROSS_SITE_THRESHOLD - 1, CROSS_SITE_WINDOW);
    if (!r.allowed && (await onceWithin(`xsite-alert:${user.id}`, CROSS_SITE_WINDOW))) {
      await raiseSecurityAlert({
        type: "CROSS_SITE_DENIED",
        severity: "HIGH",
        title: `Intentos repetidos de ver datos de otro sitio: ${user.username ?? user.id}`,
        details: { userId: user.id, lastSiteId: siteId, context, threshold: CROSS_SITE_THRESHOLD, windowMinutes: CROSS_SITE_WINDOW / 60 },
        dedupeKey: `xsite:${user.id}`,
      });
    }
  } catch (e) {
    log.error("security.anomaly_failed", { err: e });
  }
}

/** Cuenta una respuesta 401/403/500; al pasar el umbral de la ventana, una alerta. */
export async function recordStatus(kind: SpikeKind): Promise<void> {
  try {
    const r = await rateLimit(`spike:${kind}`, SPIKE_THRESHOLDS[kind], SPIKE_WINDOW);
    if (!r.allowed && (await onceWithin(`spike-alert:${kind}`, SPIKE_WINDOW))) {
      await raiseSecurityAlert({
        type: "TRAFFIC_SPIKE",
        severity: kind === "error" ? "HIGH" : "MEDIUM",
        title: `Pico de ${SPIKE_LABEL[kind]}: más de ${SPIKE_THRESHOLDS[kind]} en 5 min`,
        details: { kind, threshold: SPIKE_THRESHOLDS[kind], windowMinutes: SPIKE_WINDOW / 60 },
        dedupeKey: `spike:${kind}`,
      });
    }
  } catch (e) {
    log.error("security.anomaly_failed", { err: e });
  }
}

const kindOf = (status: 401 | 403): SpikeKind => (status === 401 ? "unauthorized" : "forbidden");

/** Respuesta JSON 401/403 de un route handler, contada para detectar picos. */
export function denied(status: 401 | 403, body: Record<string, unknown>): NextResponse {
  void recordStatus(kindOf(status));
  return NextResponse.json(body, { status });
}

/** Igual que `denied` con cuerpo de texto. */
export function deniedText(status: 401 | 403, text: string): Response {
  void recordStatus(kindOf(status));
  return new Response(text, { status });
}
