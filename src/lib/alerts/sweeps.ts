import "server-only";
import type { AlertSeverity, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createAlert, expiredFromDocs } from "@/lib/access/service";
import { pickOverstayRule, stayLevel } from "@/lib/access/rules";
import { ALERT_SEVERITY, ALERT_TYPE, PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { sendMailInBackground } from "@/lib/mail";
import { getSettings } from "@/lib/settings";
import { formatDuration } from "@/lib/time";
import { pickVehicleRule } from "@/lib/vehicles/rules";

const OPEN = { in: ["OPEN", "EXIT_BLOCKED"] as ("OPEN" | "EXIT_BLOCKED")[] };
const LEVEL_SEVERITY: Record<"warn" | "over", AlertSeverity> = { warn: "MEDIUM", over: "HIGH" };

export interface SweepResult {
  overstay: number;
  visitorNoHost: number;
  utilityOverdue: number;
  expiredDocuments: number;
  dockCallOverdue: number;
}

/**
 * Revisión periódica que genera las alertas que no dependen de una acción en caseta.
 * Idempotente: nunca repite una alerta para el mismo registro y nivel.
 */
export async function runAlertSweeps(now = new Date()): Promise<SweepResult> {
  const settings = await getSettings();
  return {
    overstay: await sweepOverstay(now),
    visitorNoHost: await sweepVisitorNoHost(now, settings["alerts.visitorHostMinutes"]),
    utilityOverdue: await sweepUtilityOverdue(now),
    expiredDocuments: await sweepExpiredDocuments(now),
    dockCallOverdue: await sweepDockCalls(now, Number(settings["dockCalls.notifyMinutes"]), Number(settings["dockCalls.entryMinutes"])),
  };
}

type Level = "warn" | "over";
const levelOf = (details: Prisma.JsonValue): string | null =>
  details && typeof details === "object" && !Array.isArray(details) && typeof details.level === "string" ? details.level : null;

/** Sobreestancia: ámbar (cerca del límite) = media; rojo (límite excedido) = alta. */
async function sweepOverstay(now: Date): Promise<number> {
  const rules = await prisma.overstayRule.findMany({ where: { active: true } });
  const personRules = rules.filter((r) => r.vehicleCategory === null);
  let created = 0;

  // Personas
  const people = await prisma.accessRecord.findMany({
    where: { status: OPEN, deletedAt: null },
    select: { id: true, siteId: true, personType: true, entryAt: true, entryCheckpointId: true, fullNameSnapshot: true, cargoAccessId: true, vehicleAccessId: true },
  });
  const candidates: { kind: "person" | "vehicle" | "cargo"; id: string; siteId: string; checkpointId: string; level: Level; minutes: number; title: string; limit: number }[] = [];
  for (const r of people) {
    if (r.cargoAccessId) continue; // el chofer se mide con la unidad
    const minutes = Math.floor((now.getTime() - r.entryAt.getTime()) / 60_000);
    const rule = pickOverstayRule(personRules, r.siteId, r.personType);
    const level = stayLevel(minutes, rule);
    if (level === "ok" || !rule) continue;
    candidates.push({
      kind: "person",
      id: r.id,
      siteId: r.siteId,
      checkpointId: r.entryCheckpointId,
      level,
      minutes,
      limit: rule.limitMinutes,
      title: `${level === "over" ? "Sobreestancia" : "Cerca del límite de estancia"}: ${r.fullNameSnapshot} (${PERSON_TYPE[r.personType]})`,
    });
  }
  // Vehículos ligeros
  const cars = await prisma.vehicleAccess.findMany({
    where: { status: "OPEN", deletedAt: null },
    select: { id: true, siteId: true, category: true, entryAt: true, entryCheckpointId: true, plate: true },
  });
  for (const v of cars) {
    const rule = pickVehicleRule(rules, v.siteId, v.category);
    const minutes = Math.floor((now.getTime() - v.entryAt.getTime()) / 60_000);
    const level = stayLevel(minutes, rule);
    if (level === "ok" || !rule) continue;
    candidates.push({
      kind: "vehicle",
      id: v.id,
      siteId: v.siteId,
      checkpointId: v.entryCheckpointId,
      level,
      minutes,
      limit: rule.limitMinutes,
      title: `${level === "over" ? "Sobreestancia" : "Cerca del límite de estancia"}: vehículo ${v.plate} (${VEHICLE_CATEGORY[v.category]})`,
    });
  }
  // Unidades de carga (regla de tractos)
  const units = await prisma.cargoAccess.findMany({
    where: { status: OPEN, deletedAt: null },
    select: { id: true, siteId: true, entryAt: true, entryCheckpointId: true, tractorEconomic: true, tractorPlate: true },
  });
  for (const c of units) {
    const rule = pickVehicleRule(rules, c.siteId, "TRACTOR");
    const minutes = Math.floor((now.getTime() - c.entryAt.getTime()) / 60_000);
    const level = stayLevel(minutes, rule);
    if (level === "ok" || !rule) continue;
    candidates.push({
      kind: "cargo",
      id: c.id,
      siteId: c.siteId,
      checkpointId: c.entryCheckpointId,
      level,
      minutes,
      limit: rule.limitMinutes,
      title: `${level === "over" ? "Sobreestancia" : "Cerca del límite de estancia"}: tracto ${c.tractorEconomic ?? c.tractorPlate}`,
    });
  }
  if (!candidates.length) return 0;

  const existing = await prisma.alert.findMany({
    where: {
      type: "OVERSTAY",
      OR: [
        { accessRecordId: { in: candidates.filter((c) => c.kind === "person").map((c) => c.id) } },
        { vehicleAccessId: { in: candidates.filter((c) => c.kind === "vehicle").map((c) => c.id) } },
        { cargoAccessId: { in: candidates.filter((c) => c.kind === "cargo").map((c) => c.id) } },
      ],
    },
    select: { accessRecordId: true, vehicleAccessId: true, cargoAccessId: true, details: true, severity: true },
  });
  const seen = new Set(
    existing.map((a) => `${a.accessRecordId ?? a.vehicleAccessId ?? a.cargoAccessId}:${levelOf(a.details) ?? (a.severity === "HIGH" ? "over" : "warn")}`),
  );
  for (const c of candidates) {
    if (seen.has(`${c.id}:${c.level}`)) continue;
    // Si ya excedió, no se genera también la de «cerca del límite»
    if (c.level === "warn" && seen.has(`${c.id}:over`)) continue;
    await prisma.$transaction((tx) =>
      createAlert(tx, {
        siteId: c.siteId,
        checkpointId: c.checkpointId,
        type: "OVERSTAY",
        severity: LEVEL_SEVERITY[c.level],
        title: `${c.title} · ${formatDuration(c.minutes * 60_000)}`,
        details: { level: c.level, minutes: c.minutes, limitMinutes: c.limit },
        accessRecordId: c.kind === "person" ? c.id : undefined,
        vehicleAccessId: c.kind === "vehicle" ? c.id : undefined,
        cargoAccessId: c.kind === "cargo" ? c.id : undefined,
      }),
    );
    seen.add(`${c.id}:${c.level}`);
    created++;
  }
  return created;
}

/** Visitante con anfitrión que no confirmó su llegada en el tiempo configurado. */
async function sweepVisitorNoHost(now: Date, minutes: number): Promise<number> {
  const rows = await prisma.accessRecord.findMany({
    where: {
      status: OPEN,
      deletedAt: null,
      personType: "VISITOR",
      hostEmployeeId: { not: null },
      hostConfirmedAt: null,
      entryAt: { lte: new Date(now.getTime() - minutes * 60_000) },
      alerts: { none: { type: "VISITOR_NO_HOST" } },
    },
    include: { hostEmployee: { select: { fullName: true } } },
  });
  for (const r of rows) {
    await prisma.$transaction((tx) =>
      createAlert(tx, {
        siteId: r.siteId,
        checkpointId: r.entryCheckpointId,
        type: "VISITOR_NO_HOST",
        severity: "MEDIUM",
        title: `Visitante sin anfitrión confirmado: ${r.fullNameSnapshot} (visita a ${r.hostEmployee?.fullName ?? "—"})`,
        details: { minutes },
        accessRecordId: r.id,
      }),
    );
  }
  return rows.length;
}

/** Utilitario que no ha regresado a la hora estimada. */
async function sweepUtilityOverdue(now: Date): Promise<number> {
  const trips = await prisma.utilityTrip.findMany({
    where: { status: "OPEN", deletedAt: null, expectedReturnAt: { lt: now } },
    include: { vehicle: { select: { economicNumber: true, plate: true } }, responsibleEmployee: { select: { fullName: true } } },
  });
  let created = 0;
  for (const t of trips) {
    const existing = await prisma.alert.findFirst({
      where: { type: "UTILITY_OVERDUE", siteId: t.siteId, details: { path: ["tripId"], equals: t.id }, NOT: { details: { path: ["reason"], equals: "off_hours" } } },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.$transaction((tx) =>
      createAlert(tx, {
        siteId: t.siteId,
        checkpointId: t.departureCheckpointId,
        type: "UTILITY_OVERDUE",
        severity: "MEDIUM",
        title: `Utilitario sin regresar a la hora estimada: ${t.vehicle.economicNumber ?? t.vehicle.plate} (${t.responsibleEmployee.fullName})`,
        details: { tripId: t.id, expectedReturnAt: t.expectedReturnAt?.toISOString(), reason: "overdue" },
      }),
    );
    created++;
  }
  return created;
}

/**
 * Llamadas a andén desde el patio pensión (D-064): alerta una sola vez por fase cuando la caseta del
 * patio no ha avisado al operador en N min, o la unidad no ha entrado por la caseta de carga en M min
 * (contados desde la llamada). Los minutos son globales (Configuración → Llamadas a andén).
 */
async function sweepDockCalls(now: Date, notifyMinutes: number, entryMinutes: number): Promise<number> {
  const calls = await prisma.dockCall.findMany({
    where: {
      OR: [
        { status: "PENDING", notifyAlertAt: null, requestedAt: { lt: new Date(now.getTime() - notifyMinutes * 60_000) } },
        { status: { in: ["PENDING", "NOTIFIED", "EN_ROUTE"] }, entryAlertAt: null, requestedAt: { lt: new Date(now.getTime() - entryMinutes * 60_000) } },
      ],
    },
    include: { dock: { select: { name: true } }, pensionStay: { select: { tractorEconomic: true, trailerEconomic: true, arrivalCheckpointId: true } } },
  });
  let created = 0;
  for (const c of calls) {
    const unit = c.pensionStay.tractorEconomic ? `tracto ${c.pensionStay.tractorEconomic}` : `remolque ${c.pensionStay.trailerEconomic ?? ""}`;
    const minutes = Math.floor((now.getTime() - c.requestedAt.getTime()) / 60_000);
    const entryLate = !c.entryAlertAt && minutes >= entryMinutes;
    const phase = entryLate ? "entry" : "notify";
    await prisma.$transaction(async (tx) => {
      // Marca primero (condicional): dos réplicas del programador no duplican la alerta
      const upd = await tx.dockCall.updateMany({
        where: { id: c.id, ...(entryLate ? { entryAlertAt: null } : { notifyAlertAt: null, status: "PENDING" }) },
        data: entryLate ? { entryAlertAt: now, ...(c.status === "PENDING" && !c.notifyAlertAt ? { notifyAlertAt: now } : {}) } : { notifyAlertAt: now },
      });
      if (upd.count !== 1) return;
      await createAlert(tx, {
        siteId: c.siteId,
        checkpointId: c.pensionStay.arrivalCheckpointId,
        type: "DOCK_CALL_OVERDUE",
        severity: c.priority === "URGENT" || entryLate ? "HIGH" : "MEDIUM",
        title: entryLate
          ? `Llamada a ${c.dock.name} sin entrar por caseta de carga (${minutes} min): ${unit}`
          : `Llamada a ${c.dock.name} sin avisar al operador (${minutes} min): ${unit}`,
        details: { dockCallId: c.id, phase, minutes, priority: c.priority },
      });
      created++;
    });
  }
  return created;
}

/** Documentos (IMSS, REPSE, póliza, licencia) que vencen mientras la persona está dentro. */
async function sweepExpiredDocuments(now: Date): Promise<number> {
  const rows = await prisma.accessRecord.findMany({
    where: {
      status: OPEN,
      deletedAt: null,
      personType: { in: ["CONTRACTOR", "SUPPLIER", "DRIVER"] },
      OR: [{ personId: { not: null } }, { companyId: { not: null } }],
      alerts: { none: { type: "EXPIRED_DOCUMENT" } },
    },
    select: { id: true, siteId: true, entryCheckpointId: true, fullNameSnapshot: true, personId: true, companyId: true, entryAt: true, company: { select: { legalName: true } } },
  });
  if (!rows.length) return 0;
  const docs = await prisma.document.findMany({
    where: {
      deletedAt: null,
      expiresAt: { not: null },
      OR: [{ personId: { in: rows.flatMap((r) => (r.personId ? [r.personId] : [])) } }, { companyId: { in: rows.flatMap((r) => (r.companyId ? [r.companyId] : [])) } }],
    },
    select: { type: true, expiresAt: true, personId: true, companyId: true },
  });
  let created = 0;
  for (const r of rows) {
    const expired = [
      ...expiredFromDocs(docs.filter((d) => d.personId && d.personId === r.personId), r.fullNameSnapshot, now),
      ...expiredFromDocs(docs.filter((d) => d.companyId && d.companyId === r.companyId), r.company?.legalName ?? "empresa", now),
      // Solo los que vencieron después de entrar: los vencidos al entrar ya se revisaron en caseta
    ].filter((e) => e.expiredAt > r.entryAt);
    if (!expired.length) continue;
    await prisma.$transaction((tx) =>
      createAlert(tx, {
        siteId: r.siteId,
        checkpointId: r.entryCheckpointId,
        type: "EXPIRED_DOCUMENT",
        severity: "HIGH",
        title: `Documento vencido con la persona dentro: ${r.fullNameSnapshot}`,
        details: { documents: expired.map((e) => ({ label: e.label, expiredAt: e.expiredAt.toISOString() })) },
        accessRecordId: r.id,
      }),
    );
    created++;
  }
  return created;
}

const RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/**
 * Avisa las alertas nuevas: notificación en el sistema a quienes atienden alertas en el
 * sitio y correo según la severidad mínima configurada. Solo alertas de las últimas 2 h.
 */
export async function dispatchAlerts(now = new Date()): Promise<number> {
  const pending = await prisma.alert.findMany({
    where: { notifiedAt: null, createdAt: { gte: new Date(now.getTime() - 2 * 3600_000) } },
    include: { site: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  if (!pending.length) return 0;
  const settings = await getSettings();
  const minRank = RANK[settings["alerts.emailMinSeverity"]] ?? 1;
  const extra = settings["alerts.emailRecipients"]
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  const siteIds = [...new Set(pending.map((a) => a.siteId))];
  const recipients = await prisma.user.findMany({
    where: {
      active: true,
      deletedAt: null,
      role: { permissions: { some: { permission: { key: "alerts.manage" } } } },
      OR: [{ role: { key: { in: ["SUPERADMIN"] } } }, { sites: { some: { siteId: { in: siteIds } } } }],
    },
    select: { id: true, email: true, role: { select: { key: true } }, sites: { select: { siteId: true } } },
  });
  for (const a of pending) {
    const users = recipients.filter((u) => u.role.key === "SUPERADMIN" || u.sites.some((s) => s.siteId === a.siteId));
    const label = `${ALERT_SEVERITY[a.severity]} · ${ALERT_TYPE[a.type] ?? a.type}`;
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.alert.updateMany({ where: { id: a.id, notifiedAt: null }, data: { notifiedAt: now } });
      if (!claimed.count) return; // otra instancia ya la avisó
      if (users.length) {
        await tx.notification.createMany({
          data: users.map((u) => ({ userId: u.id, title: `Alerta ${label} · ${a.site.name}`, body: a.title, link: `/alertas/${a.id}` })),
        });
      }
    });
    if ((RANK[a.severity] ?? 3) <= minRank) {
      const to = [...new Set([...users.map((u) => u.email).filter((e): e is string => !!e && !e.endsWith(".example.mx")), ...extra])];
      if (to.length) {
        sendMailInBackground({
          to: to.join(","),
          subject: `[SCA] Alerta ${label} – ${a.site.name}`,
          text: `${a.title}\n\nSitio: ${a.site.name}\nSeveridad: ${ALERT_SEVERITY[a.severity]}\nTipo: ${ALERT_TYPE[a.type] ?? a.type}\n\nAtiéndala en el sistema: /alertas/${a.id}`,
        });
      }
    }
  }
  return pending.length;
}
