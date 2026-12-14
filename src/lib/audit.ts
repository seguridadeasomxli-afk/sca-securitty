import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, type Tx } from "./db";
import { computeAuditHash, redact, type AuditInput } from "./audit-core";
import { getRequestMeta, type RequestMeta } from "./request-meta";

export type { AuditInput } from "./audit-core";

const AUDIT_LOCK_KEY = 72_310_001; // pg_advisory_xact_lock: serializa la cadena de hashes

async function insert(tx: Tx, input: AuditInput) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AUDIT_LOCK_KEY})`;
  const last = await tx.auditLog.findFirst({ orderBy: { id: "desc" }, select: { hash: true } });
  const meta: Partial<RequestMeta> =
    input.ip !== undefined || input.userAgent !== undefined ? {} : await getRequestMeta();
  const row = {
    at: new Date(),
    userId: input.userId ?? null,
    action: input.action,
    entityType: input.entityType ?? null,
    entityId: input.entityId ?? null,
    before: redact(input.before),
    after: redact(input.after),
    ip: input.ip ?? meta.ip ?? null,
    userAgent: input.userAgent ?? meta.userAgent ?? null,
    deviceId: input.deviceId ?? meta.deviceId ?? null,
    prevHash: last?.hash ?? null,
  };
  const hash = computeAuditHash(row);
  await tx.auditLog.create({
    data: {
      ...row,
      before: row.before === null ? Prisma.JsonNull : (row.before as Prisma.InputJsonValue),
      after: row.after === null ? Prisma.JsonNull : (row.after as Prisma.InputJsonValue),
      hash,
    },
  });
  // Aviso en tiempo real (monitor, alertas). NOTIFY es transaccional: se entrega solo si
  // la transacción se confirma, así el monitor nunca ve cambios revertidos.
  await tx.$executeRaw`SELECT pg_notify('sca_events', ${JSON.stringify({ a: row.action, t: row.entityType, i: row.entityId })})`;
}

/**
 * Escribe en la bitácora inmutable. Si se pasa `tx`, se escribe dentro de esa
 * transacción (recomendado: el cambio y su auditoría se confirman juntos).
 */
export async function writeAudit(input: AuditInput, tx?: Tx): Promise<void> {
  if (tx) return insert(tx, input);
  await prisma.$transaction((t) => insert(t, input));
}

/** Verifica la integridad de la cadena completa (o de las últimas `limit` filas). */
export async function verifyAuditChain(limit = 5000): Promise<{ ok: boolean; checked: number; brokenAtId?: string }> {
  const rows = await prisma.auditLog.findMany({ orderBy: { id: "desc" }, take: limit });
  rows.reverse();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (i > 0 && r.prevHash !== rows[i - 1]!.hash) return { ok: false, checked: i, brokenAtId: r.id.toString() };
    const expected = computeAuditHash({
      at: r.at,
      userId: r.userId,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
      ip: r.ip,
      userAgent: r.userAgent,
      deviceId: r.deviceId,
      prevHash: r.prevHash,
    });
    if (expected !== r.hash) return { ok: false, checked: i, brokenAtId: r.id.toString() };
  }
  return { ok: true, checked: rows.length };
}
