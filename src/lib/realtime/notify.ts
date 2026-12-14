import type { Tx } from "@/lib/db";

export const LIVE_CHANNEL = "sca_events";

/**
 * Aviso transaccional para el monitor en vivo. Se entrega al confirmar la transacción
 * (NOTIFY de PostgreSQL). Toda escritura de auditoría ya avisa; esto es para cambios que
 * no pasan por `writeAudit` (p. ej. alertas creadas por el sistema).
 */
export async function notifyLive(tx: Tx, e: { action: string; entityType: string; entityId: string; siteId?: string | null }) {
  await tx.$executeRaw`SELECT pg_notify(${LIVE_CHANNEL}, ${JSON.stringify({ a: e.action, t: e.entityType, i: e.entityId, s: e.siteId ?? undefined })})`;
}
