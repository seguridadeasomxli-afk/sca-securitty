import "server-only";
import type { MusterCheckStatus } from "@prisma/client";
import type { CurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AccessError, TX_OPTIONS } from "@/lib/access/service";
import { siteAllowed } from "@/lib/security/anomalies";
import { assertSiteActions } from "@/lib/modules/guards";

const OPEN = { in: ["OPEN", "EXIT_BLOCKED"] as ("OPEN" | "EXIT_BLOCKED")[] };

/**
 * Inicia una evacuación: la lista es exactamente quienes tienen entrada abierta en el
 * sitio en ese momento (personas, choferes y ocupantes de vehículos). Si ya hay una
 * activa, se devuelve esa.
 */
export async function startMuster(user: CurrentUser, siteId: string): Promise<{ musterId: string; created: boolean }> {
  if (!(await siteAllowed(user, siteId, "muster-start"))) throw new AccessError("No tienes acceso a este sitio.");
  await assertSiteActions(user, siteId, "monitor.muster");
  return prisma.$transaction(async (tx) => {
    // Serializa inicios simultáneos desde dos tabletas
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`muster:${siteId}`}))`;
    const active = await tx.musterEvent.findFirst({ where: { siteId, closedAt: null }, select: { id: true } });
    if (active) return { musterId: active.id, created: false };
    const records = await tx.accessRecord.findMany({ where: { siteId, status: OPEN, deletedAt: null }, select: { id: true } });
    const m = await tx.musterEvent.create({
      data: { siteId, startedById: user.id, checks: { create: records.map((r) => ({ accessRecordId: r.id })) } },
    });
    await writeAudit({ userId: user.id, action: "MUSTER_START", entityType: "MusterEvent", entityId: m.id, after: { siteId, people: records.length } }, tx);
    return { musterId: m.id, created: true };
  }, TX_OPTIONS);
}

async function loadOpenMuster(user: CurrentUser, musterId: string) {
  const m = await prisma.musterEvent.findUnique({ where: { id: musterId } });
  if (!m || !(await siteAllowed(user, m.siteId, "muster"))) throw new AccessError("La evacuación no existe.");
  if (m.closedAt) throw new AccessError("La evacuación ya se cerró.");
  return m;
}

/** Pase de lista: presente, no localizado o volver a pendiente. */
export async function checkMuster(user: CurrentUser, musterId: string, checkId: string, status: MusterCheckStatus) {
  await loadOpenMuster(user, musterId);
  await prisma.$transaction(async (tx) => {
    const c = await tx.musterCheck.findFirst({ where: { id: checkId, musterId } });
    if (!c) throw new AccessError("La persona no está en esta lista.");
    await tx.musterCheck.update({
      where: { id: checkId },
      data: status === "PENDING" ? { status, checkedAt: null, checkedById: null } : { status, checkedAt: new Date(), checkedById: user.id },
    });
    await writeAudit({ userId: user.id, action: "MUSTER_CHECK", entityType: "MusterEvent", entityId: musterId, before: { status: c.status }, after: { checkId, status } }, tx);
  });
}

/** Agrega a la lista a quienes entraron después de iniciar la evacuación. */
export async function addLateEntries(user: CurrentUser, musterId: string): Promise<number> {
  const m = await loadOpenMuster(user, musterId);
  return prisma.$transaction(async (tx) => {
    const records = await tx.accessRecord.findMany({
      where: { siteId: m.siteId, status: OPEN, deletedAt: null, musterChecks: { none: { musterId } } },
      select: { id: true },
    });
    if (!records.length) return 0;
    await tx.musterCheck.createMany({ data: records.map((r) => ({ musterId, accessRecordId: r.id })), skipDuplicates: true });
    await writeAudit({ userId: user.id, action: "MUSTER_CHECK", entityType: "MusterEvent", entityId: musterId, after: { added: records.length } }, tx);
    return records.length;
  });
}

export async function closeMuster(user: CurrentUser, musterId: string, notes: string | null) {
  await loadOpenMuster(user, musterId);
  await prisma.$transaction(async (tx) => {
    const counts = await tx.musterCheck.groupBy({ by: ["status"], where: { musterId }, _count: { _all: true } });
    await tx.musterEvent.update({ where: { id: musterId }, data: { closedAt: new Date(), notes: notes?.trim() || null } });
    await writeAudit(
      { userId: user.id, action: "MUSTER_CLOSE", entityType: "MusterEvent", entityId: musterId, after: { counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])), notes } },
      tx,
    );
  });
}
