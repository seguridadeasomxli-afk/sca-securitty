import "server-only";
import { createHash, sign } from "node:crypto";
import { stableStringify } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { auditSigningKeys } from "@/lib/keys";

export const AUDIT_EXPORT_MAX = 100_000;

/**
 * Exportación de la bitácora firmada con Ed25519 (§9) para entregar a auditores. El archivo
 * incluye cada fila con su hash y el hash anterior, de modo que el auditor puede:
 *  1) recalcular el hash de cada fila y el encadenamiento,
 *  2) recalcular `sha256Filas` y verificar la `firma` del manifiesto con `llavePublica`.
 * Verificación: `node scripts/verificar-bitacora.mjs archivo.json`.
 */
export async function buildSignedAuditExport(from: Date, to: Date, exportedBy: string) {
  const rows = await prisma.auditLog.findMany({ where: { at: { gte: from, lt: to } }, orderBy: { id: "asc" }, take: AUDIT_EXPORT_MAX + 1 });
  const truncated = rows.length > AUDIT_EXPORT_MAX;
  const filas = rows.slice(0, AUDIT_EXPORT_MAX).map((r) => ({
    id: r.id.toString(),
    at: r.at.toISOString(),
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
    hash: r.hash,
  }));
  const { privateKey, publicKey } = auditSigningKeys();
  const manifiesto = {
    formato: "sca-bitacora/v1",
    generado: new Date().toISOString(),
    generadoPor: exportedBy,
    desde: from.toISOString(),
    hasta: to.toISOString(),
    filas: filas.length,
    truncado: truncated,
    primerId: filas[0]?.id ?? null,
    ultimoId: filas.at(-1)?.id ?? null,
    hashAnteriorInicial: filas[0]?.prevHash ?? null,
    hashFinal: filas.at(-1)?.hash ?? null,
    sha256Filas: createHash("sha256").update(stableStringify(filas)).digest("hex"),
    algoritmoFirma: "Ed25519",
    llavePublica: publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
  const firma = sign(null, Buffer.from(stableStringify(manifiesto)), privateKey).toString("base64");
  return { manifiesto, firma, filas };
}
