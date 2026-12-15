import "server-only";
import { Prisma } from "@prisma/client";
import { computeAuditHash } from "@/lib/audit-core";
import { prisma } from "@/lib/db";
import { raiseSecurityAlert } from "./alerts";

const CHECKPOINT_KEY = "audit.chainCheckpoint";
const BATCH = 5000;
const FULL_EVERY_MS = 24 * 3600_000;

interface Checkpoint {
  id: string; // bigint como texto
  hash: string;
  fullAt: string | null;
}

export interface ChainResult {
  ok: boolean;
  mode: "incremental" | "full";
  checked: number;
  brokenAtId?: string;
  reason?: string;
}

type Row = Awaited<ReturnType<typeof prisma.auditLog.findMany>>[number];

function rowHash(r: Row) {
  return computeAuditHash({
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
}

/**
 * Verifica la cadena de hashes de la bitácora (SEC-003, §9). Incremental desde el último punto
 * verificado (que debe seguir intacto) y completa una vez al día. Si se rompe, alerta crítica.
 */
export async function verifyAuditChainJob(now = new Date()): Promise<ChainResult> {
  const setting = await prisma.systemSetting.findUnique({ where: { key: CHECKPOINT_KEY } });
  const cp = (setting?.value ?? null) as Checkpoint | null;
  const full = !cp || !cp.fullAt || now.getTime() - new Date(cp.fullAt).getTime() > FULL_EVERY_MS;

  let prevHash: string | null = null;
  let afterId: bigint | null = null;
  if (!full && cp) {
    const anchor = await prisma.auditLog.findUnique({ where: { id: BigInt(cp.id) } });
    if (!anchor || anchor.hash !== cp.hash || rowHash(anchor) !== anchor.hash) {
      return fail({ ok: false, mode: "incremental", checked: 0, brokenAtId: cp.id, reason: "El último registro verificado fue alterado o eliminado." });
    }
    prevHash = anchor.hash;
    afterId = anchor.id;
  }

  let checked = 0;
  let last: Row | null = null;
  for (;;) {
    const rows: Row[] = await prisma.auditLog.findMany({ where: afterId === null ? {} : { id: { gt: afterId } }, orderBy: { id: "asc" }, take: BATCH });
    if (!rows.length) break;
    for (const r of rows) {
      // El primer registro de la bitácora (génesis) no tiene anterior
      const linked = checked === 0 && afterId === null ? r.prevHash === null : r.prevHash === prevHash;
      if (!linked || rowHash(r) !== r.hash) {
        return fail({ ok: false, mode: full ? "full" : "incremental", checked, brokenAtId: r.id.toString(), reason: linked ? "El contenido no coincide con su hash." : "La cadena no enlaza con el registro anterior (registro eliminado o insertado)." });
      }
      prevHash = r.hash;
      afterId = r.id;
      last = r;
      checked++;
    }
  }
  const head = last ?? (cp ? { id: BigInt(cp.id), hash: cp.hash } : null);
  if (head) {
    const value: Checkpoint = { id: head.id.toString(), hash: head.hash, fullAt: full ? now.toISOString() : (cp?.fullAt ?? null) };
    await prisma.systemSetting.upsert({
      where: { key: CHECKPOINT_KEY },
      create: { key: CHECKPOINT_KEY, value: value as unknown as Prisma.InputJsonValue },
      update: { value: value as unknown as Prisma.InputJsonValue },
    });
  }
  return { ok: true, mode: full ? "full" : "incremental", checked };
}

async function fail(r: ChainResult): Promise<ChainResult> {
  await raiseSecurityAlert({
    type: "AUDIT_CHAIN_BROKEN",
    severity: "CRITICAL",
    title: `Bitácora de auditoría alterada (registro ${r.brokenAtId})`,
    details: { ...r },
    dedupeKey: `audit-chain:${r.brokenAtId}`,
  });
  return r;
}
