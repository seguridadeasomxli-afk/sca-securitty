import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { AMENDABLE_FIELDS, diffAmendment, type AmendableState, type Changes } from "./amendment-rules";
import { AccessError } from "./service";
import { siteAllowed } from "@/lib/security/anomalies";

function stateOf(r: { entryAt: Date; exitAt: Date | null; badgeReturned: boolean | null; companySnapshot: string | null; notes: string | null }): AmendableState {
  return { entryAt: r.entryAt.toISOString(), exitAt: r.exitAt?.toISOString() ?? null, badgeReturned: r.badgeReturned, companySnapshot: r.companySnapshot, notes: r.notes };
}

async function closedRecord(user: CurrentUser, id: string) {
  const r = await prisma.accessRecord.findFirst({ where: { id, deletedAt: null }, include: { badge: true } });
  if (!r || !(await siteAllowed(user, r.siteId, "amendment"))) throw new AccessError("Registro no encontrado.");
  if (r.status !== "CLOSED") throw new AccessError("Solo los registros cerrados se enmiendan; los abiertos se corrigen registrando la salida.");
  return r;
}

/** Solicita una enmienda (queda pendiente de autorización de otro supervisor). */
export async function requestAmendment(user: CurrentUser, recordId: string, requested: Partial<AmendableState>, justification: string) {
  const r = await closedRecord(user, recordId);
  if (justification.trim().length < 10) throw new AccessError("La justificación debe tener al menos 10 caracteres.");
  if (await prisma.recordAmendment.count({ where: { entityType: "AccessRecord", entityId: r.id, status: "PENDING" } })) {
    throw new AccessError("Ya hay una enmienda pendiente para este registro.");
  }
  if (requested.badgeReturned !== undefined && !r.badgeId) delete requested.badgeReturned;
  const { changes, error } = diffAmendment(stateOf(r), requested, new Date());
  if (error) throw new AccessError(error);
  return prisma.$transaction(async (tx) => {
    const a = await tx.recordAmendment.create({
      data: { entityType: "AccessRecord", entityId: r.id, changes: changes as object, justification: justification.trim().slice(0, 1000), requestedById: user.id },
    });
    await writeAudit({ userId: user.id, action: "AMEND_REQUEST", entityType: "AccessRecord", entityId: r.id, after: { amendmentId: a.id, changes } }, tx);
    return a;
  });
}

/** Autoriza o rechaza. Quien solicita no puede autorizar su propia enmienda. */
export async function reviewAmendment(user: CurrentUser, amendmentId: string, approve: boolean, note?: string) {
  if (!user.permissions.has("record.edit.closed")) throw new AccessError("No tienes permiso para autorizar enmiendas.");
  const a = await prisma.recordAmendment.findUnique({ where: { id: amendmentId } });
  if (!a || a.entityType !== "AccessRecord" || a.status !== "PENDING") throw new AccessError("La enmienda no está pendiente.");
  if (a.requestedById === user.id) throw new AccessError("Otra persona con permiso debe autorizar la enmienda que solicitaste.");
  const r = await closedRecord(user, a.entityId);
  const changes = a.changes as Changes;

  await prisma.$transaction(async (tx) => {
    const upd = await tx.recordAmendment.updateMany({
      where: { id: a.id, status: "PENDING" },
      data: { status: approve ? "APPROVED" : "REJECTED", reviewedById: user.id, reviewedAt: new Date() },
    });
    if (upd.count === 0) throw new AccessError("La enmienda ya fue revisada.");
    if (!approve) {
      await writeAudit({ userId: user.id, action: "AMEND_REJECT", entityType: "AccessRecord", entityId: r.id, after: { amendmentId: a.id, note: note ?? null } }, tx);
      return;
    }
    // El registro no debe haber cambiado desde la solicitud
    const current = stateOf(r);
    const data: Record<string, unknown> = {};
    for (const f of AMENDABLE_FIELDS) {
      const c = changes[f];
      if (!c) continue;
      const cur = current[f];
      const sameFrom = f === "entryAt" || f === "exitAt" ? (cur ? new Date(cur as string).getTime() : null) === (c.from ? new Date(c.from as string).getTime() : null) : cur === c.from;
      if (!sameFrom) throw new AccessError("El registro cambió desde que se solicitó la enmienda; solicítala de nuevo.");
      data[f] = (f === "entryAt" || f === "exitAt") && c.to ? new Date(c.to as string) : c.to;
    }
    // El trigger access_records_guard solo deja modificar un registro cerrado con una enmienda
    // APROBADA por otra persona (SEC-003): se le indica cuál con una variable local a la transacción.
    await tx.$executeRaw`SELECT set_config('sca.amendment_id', ${a.id}, true)`;
    await tx.accessRecord.update({ where: { id: r.id }, data });
    if (changes.badgeReturned && r.badge) {
      const returned = changes.badgeReturned.to === true;
      if (returned && r.badge.status === "LOST") await tx.badge.update({ where: { id: r.badge.id }, data: { status: "AVAILABLE" } });
      if (!returned && r.badge.status === "AVAILABLE") await tx.badge.update({ where: { id: r.badge.id }, data: { status: "LOST" } });
    }
    await writeAudit(
      {
        userId: user.id,
        action: "AMEND",
        entityType: "AccessRecord",
        entityId: r.id,
        before: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v!.from])),
        after: { ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v!.to])), amendmentId: a.id, requestedBy: a.requestedById, justification: a.justification },
      },
      tx,
    );
  });
}
