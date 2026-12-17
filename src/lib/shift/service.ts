import "server-only";
import { assertCheckpointActions } from "@/lib/modules/guards";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/session";
import { AccessError, resolveCheckpoint, verifySupervisor } from "@/lib/access/service";
import { notifyLive } from "@/lib/realtime/notify";
import { storeEvidence } from "@/lib/storage";
import { siteMinuteOfDay } from "@/lib/time";
import { handoverPeriodStart, shiftForHandover } from "./rules";

const OPEN = ["OPEN", "EXIT_BLOCKED"] as const;

export interface HandoverSummary {
  since: string;
  until: string;
  movements: {
    personEntries: number;
    personExits: number;
    vehicleEntries: number;
    vehicleExits: number;
    cargoEntries: number;
    cargoExits: number;
    utilityDepartures: number;
    utilityReturns: number;
  };
  inside: { persons: Record<string, number>; personsTotal: number; vehicles: number; cargo: number; blocked: number; yard: number; utilitiesOut: number };
  badges: {
    assigned: { folio: string; name: string }[];
    notReturned: { folio: string; name: string; exitAt: string }[];
    /** Gafetes del sitio marcados como extraviados (total, no solo del periodo). */
    lostTotal: number;
  };
  alerts: { id: string; title: string; severity: string; status: string }[];
  log: { at: string; user: string; text: string }[];
}

/** Resumen de la caseta desde la última entrega de turno (o 12 h atrás). */
export async function handoverSummary(checkpointId: string, now = new Date()): Promise<HandoverSummary> {
  const cp = await prisma.checkpoint.findUniqueOrThrow({ where: { id: checkpointId }, select: { siteId: true } });
  const siteId = cp.siteId;
  const last = await prisma.shiftHandover.findFirst({ where: { checkpointId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const since = handoverPeriodStart(last?.createdAt ?? null, now);
  const range = { gte: since, lte: now };
  const [pe, px, ve, vx, ce, cx, ud, ur, persons, vehicles, cargo, blocked, yard, utilitiesOut, assigned, notReturned, lost, alerts, log] = await Promise.all([
    prisma.accessRecord.count({ where: { entryCheckpointId: checkpointId, entryAt: range, deletedAt: null } }),
    prisma.accessRecord.count({ where: { exitCheckpointId: checkpointId, exitAt: range, deletedAt: null } }),
    prisma.vehicleAccess.count({ where: { entryCheckpointId: checkpointId, entryAt: range, deletedAt: null } }),
    prisma.vehicleAccess.count({ where: { exitCheckpointId: checkpointId, exitAt: range, deletedAt: null } }),
    prisma.cargoAccess.count({ where: { entryCheckpointId: checkpointId, entryAt: range, deletedAt: null } }),
    prisma.cargoAccess.count({ where: { exitCheckpointId: checkpointId, exitAt: range, deletedAt: null } }),
    prisma.utilityTrip.count({ where: { departureCheckpointId: checkpointId, departedAt: range, deletedAt: null } }),
    prisma.utilityTrip.count({ where: { returnCheckpointId: checkpointId, returnedAt: range, deletedAt: null } }),
    prisma.accessRecord.groupBy({ by: ["personType"], where: { siteId, status: { in: [...OPEN] }, deletedAt: null }, _count: { _all: true } }),
    prisma.vehicleAccess.count({ where: { siteId, status: { in: [...OPEN] }, deletedAt: null } }),
    prisma.cargoAccess.count({ where: { siteId, status: { in: [...OPEN] }, deletedAt: null } }),
    prisma.cargoAccess.count({ where: { siteId, status: "EXIT_BLOCKED", deletedAt: null } }),
    prisma.yardStay.count({ where: { siteId, status: "IN_YARD" } }),
    prisma.utilityTrip.count({ where: { siteId, status: "OPEN", deletedAt: null } }),
    prisma.accessRecord.findMany({
      where: { siteId, status: { in: [...OPEN] }, badgeId: { not: null }, deletedAt: null },
      select: { fullNameSnapshot: true, badge: { select: { folio: true } } },
      orderBy: { entryAt: "asc" },
      take: 200,
    }),
    prisma.accessRecord.findMany({
      where: { siteId, status: "CLOSED", badgeReturned: false, exitAt: range, deletedAt: null },
      select: { fullNameSnapshot: true, exitAt: true, badge: { select: { folio: true } } },
      take: 100,
    }),
    prisma.badge.count({ where: { siteId, status: "LOST", deletedAt: null } }),
    prisma.alert.findMany({
      where: { siteId, OR: [{ status: { not: "RESOLVED" } }, { createdAt: range }] },
      select: { id: true, title: true, severity: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.shiftLogEntry.findMany({
      where: { checkpointId, createdAt: range },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const personMap = Object.fromEntries(persons.map((g) => [g.personType, g._count._all]));
  return {
    since: since.toISOString(),
    until: now.toISOString(),
    movements: { personEntries: pe, personExits: px, vehicleEntries: ve, vehicleExits: vx, cargoEntries: ce, cargoExits: cx, utilityDepartures: ud, utilityReturns: ur },
    inside: {
      persons: personMap,
      personsTotal: Object.values(personMap).reduce((a, b) => a + b, 0),
      vehicles,
      cargo,
      blocked,
      yard,
      utilitiesOut,
    },
    badges: {
      assigned: assigned.map((r) => ({ folio: r.badge!.folio, name: r.fullNameSnapshot })),
      notReturned: notReturned.map((r) => ({ folio: r.badge?.folio ?? "—", name: r.fullNameSnapshot, exitAt: r.exitAt!.toISOString() })),
      lostTotal: lost,
    },
    alerts: alerts.map((a) => ({ id: a.id, title: a.title, severity: a.severity, status: a.status })),
    log: log.map((l) => ({ at: l.createdAt.toISOString(), user: l.user.name, text: l.text })),
  };
}

/** Novedad del turno con hasta 3 fotos. */
export async function addShiftLog(user: CurrentUser, input: { checkpointId: string; text: string; photos: string[] }) {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, "shift_log.create");
  if (input.photos.length > 3) throw new AccessError("Máximo 3 fotos por novedad.");
  return prisma.$transaction(async (tx) => {
    const e = await tx.shiftLogEntry.create({ data: { checkpointId: cp.id, userId: user.id, text: input.text.trim() } });
    for (const dataUrl of input.photos) {
      await storeEvidence(tx, { kind: "LOG_PHOTO", entityType: "ShiftLogEntry", entityId: e.id, dataUrl, uploadedById: user.id, siteCode: cp.site.code });
    }
    await writeAudit({ userId: user.id, action: "SHIFT_LOG", entityType: "ShiftLogEntry", entityId: e.id, after: { checkpointId: cp.id, photos: input.photos.length } }, tx);
    return e.id;
  });
}

/**
 * Entrega de turno: firma quien entrega y quien recibe (con su usuario y contraseña).
 * El resumen se congela en ese momento.
 */
export async function registerHandover(
  user: CurrentUser,
  input: {
    checkpointId: string;
    notes?: string;
    outgoingSignature: string;
    incoming: { username: string; password: string; totp?: string };
    incomingSignature: string;
  },
): Promise<string> {
  const cp = await resolveCheckpoint(user, input.checkpointId);
  await assertCheckpointActions(user, cp, ["shift.handover.give", "shift.handover.receive"]);
  let incomingId: string;
  try {
    incomingId = await verifySupervisor({ ...input.incoming, justification: "" }, cp.siteId, user.id, "shift.handover");
  } catch (e) {
    if (e instanceof AccessError) throw new AccessError("No se pudo verificar a quien recibe el turno: usuario o contraseña incorrectos, o sin permiso en este sitio.");
    throw e;
  }
  if (incomingId === user.id) throw new AccessError("Quien recibe el turno debe ser otra persona.");
  const now = new Date();
  const summary = await handoverSummary(cp.id, now);
  const shifts = await prisma.shift.findMany({ where: { siteId: cp.siteId, active: true } });
  const shift = shiftForHandover(shifts, siteMinuteOfDay(now, cp.site.timezone));
  return prisma.$transaction(async (tx) => {
    const h = await tx.shiftHandover.create({
      data: {
        checkpointId: cp.id,
        shiftId: shift?.id ?? null,
        outgoingUserId: user.id,
        incomingUserId: incomingId,
        summary: summary as unknown as object,
        notes: input.notes?.trim() || null,
        outgoingSignedAt: now,
        incomingSignedAt: now,
      },
    });
    await storeEvidence(tx, { kind: "SIGNATURE", entityType: "ShiftHandover", entityId: h.id, dataUrl: input.outgoingSignature, uploadedById: user.id, siteCode: cp.site.code });
    await storeEvidence(tx, { kind: "SIGNATURE", entityType: "ShiftHandover", entityId: h.id, dataUrl: input.incomingSignature, uploadedById: incomingId, siteCode: cp.site.code });
    await writeAudit(
      {
        userId: user.id,
        action: "SHIFT_HANDOVER",
        entityType: "ShiftHandover",
        entityId: h.id,
        after: { checkpointId: cp.id, incomingUserId: incomingId, shift: shift?.name ?? null, inside: summary.inside.personsTotal },
      },
      tx,
    );
    await notifyLive(tx, { action: "SHIFT_HANDOVER", entityType: "ShiftHandover", entityId: h.id, siteId: cp.siteId });
    return h.id;
  });
}
