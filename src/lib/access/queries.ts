import "server-only";
import { availableValues } from "@/lib/catalogs/values";
import { resolveEmployeeCode, visitSignatureOk } from "./badges";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { latestEvidenceUrls } from "@/lib/storage";
import { classifyScan, normalizeCode, pickOverstayRule, stayLevel, type StayLevel } from "./rules";

export interface InsideRow {
  id: string;
  personType: string;
  fullName: string;
  company: string | null;
  host: string | null;
  badgeFolio: string | null;
  accessLevel: string | null;
  accessLevelColor: string | null;
  zones: string[];
  entryAt: Date;
  entryCheckpoint: string;
  minutes: number;
  level: StayLevel;
  photoUrl: string | null;
  employeeNumber: string | null;
  hostConfirmed: boolean;
  items: { id: string; description: string; serialNumber: string | null }[];
}

const insideInclude = {
  badge: true,
  accessLevel: true,
  hostEmployee: true,
  entryCheckpoint: true,
  employee: { select: { employeeNumber: true } },
  items: true,
} satisfies Prisma.AccessRecordInclude;

/** Personas con entrada abierta en el sitio, con semáforo de permanencia. */
export async function insideNow(siteId: string, opts: { q?: string; take?: number; personType?: string } = {}): Promise<InsideRow[]> {
  const q = opts.q?.trim();
  const where: Prisma.AccessRecordWhereInput = {
    siteId,
    status: { in: ["OPEN", "EXIT_BLOCKED"] },
    deletedAt: null,
    ...(opts.personType ? { personType: opts.personType as Prisma.EnumPersonTypeFilter["equals"] } : {}),
    ...(q
      ? {
          OR: [
            { fullNameSnapshot: { contains: q, mode: "insensitive" } },
            { companySnapshot: { contains: q, mode: "insensitive" } },
            { badge: { folio: { equals: q, mode: "insensitive" } } },
            { employee: { employeeNumber: { equals: q, mode: "insensitive" } } },
            { employee: { badgeCode: { equals: q, mode: "insensitive" } } },
            { idNumber: { equals: normalizeCode(q) } },
          ],
        }
      : {}),
  };
  const [rows, rules] = await Promise.all([
    prisma.accessRecord.findMany({ where, include: insideInclude, orderBy: { entryAt: "asc" }, take: opts.take ?? 300 }),
    prisma.overstayRule.findMany({ where: { active: true, vehicleCategory: null } }),
  ]);
  const photos = await latestEvidenceUrls("AccessRecord", rows.map((r) => r.id));
  const now = Date.now();
  return rows.map((r) => {
    const minutes = Math.floor((now - r.entryAt.getTime()) / 60_000);
    return {
      id: r.id,
      personType: r.personType,
      fullName: r.fullNameSnapshot,
      company: r.companySnapshot,
      host: r.hostEmployee?.fullName ?? null,
      badgeFolio: r.badge?.folio ?? null,
      accessLevel: r.accessLevel?.name ?? null,
      accessLevelColor: r.accessLevel?.badgeColor ?? null,
      zones: r.accessLevel?.allowedZoneTypes ?? [],
      entryAt: r.entryAt,
      entryCheckpoint: r.entryCheckpoint.name,
      minutes,
      level: stayLevel(minutes, pickOverstayRule(rules, siteId, r.personType)),
      photoUrl: photos.get(r.id)?.PERSON_PHOTO ?? null,
      employeeNumber: r.employee?.employeeNumber ?? null,
      hostConfirmed: !!r.hostConfirmedAt,
      items: r.items.map((i) => ({ id: i.id, description: i.description, serialNumber: i.serialNumber })),
    };
  });
}

export async function insideCounts(siteId: string): Promise<Record<string, number>> {
  const g = await prisma.accessRecord.groupBy({
    by: ["personType"],
    where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null },
    _count: { _all: true },
  });
  return Object.fromEntries(g.map((x) => [x.personType, x._count._all]));
}

/** Datos para el formulario de entrada de externos. */
export async function entryFormOptions(siteId: string, checkpointId?: string | null) {
  const [idTypes, reasons, badges, companies, hosts] = await Promise.all([
    availableValues("tipos-identificacion", { siteId, checkpointId }),
    availableValues("motivos-visita", { siteId, checkpointId }),
    prisma.badge.findMany({
      where: { siteId, status: "AVAILABLE", deletedAt: null },
      include: { accessLevel: true },
      orderBy: { folio: "asc" },
    }),
    prisma.company.findMany({
      where: { deletedAt: null, status: { not: "INACTIVE" } },
      select: { id: true, legalName: true, rfc: true, type: true },
      orderBy: { legalName: "asc" },
    }),
    prisma.employee.findMany({
      where: { siteId, status: "ACTIVE", deletedAt: null },
      select: { id: true, fullName: true, department: true, position: true },
      orderBy: { fullName: "asc" },
    }),
  ]);
  return {
    idTypes: idTypes.map((t) => ({ id: t.id, name: t.name })),
    reasons: reasons.map((r) => ({ id: r.id, name: r.name })),
    badges: badges.map((b) => ({
      id: b.id,
      folio: b.folio,
      type: b.type,
      level: b.accessLevel.name,
      color: b.accessLevel.badgeColor,
      zones: b.accessLevel.allowedZoneTypes,
      requiresEscort: b.accessLevel.requiresEscort,
    })),
    companies,
    hosts: hosts.map((h) => ({ id: h.id, name: h.fullName, detail: [h.position, h.department].filter(Boolean).join(" · ") })),
  };
}
export type EntryFormOptions = Awaited<ReturnType<typeof entryFormOptions>>;

export interface KnownPerson {
  personId: string;
  type: string;
  fullName: string;
  companyId: string | null;
  companyName: string | null;
  photoUrl: string | null;
  lastVisitAt: Date | null;
  lastHostId: string | null;
  lastReasonId: string | null;
}

/** Autocompletado de visitante recurrente por identificación, con su foto previa. */
export async function findKnownPerson(idTypeId: string, idNumber: string): Promise<KnownPerson | null> {
  const num = normalizeCode(idNumber);
  if (num.length < 3) return null;
  const p = await prisma.person.findFirst({
    where: { idTypeId, idNumber: { equals: num, mode: "insensitive" }, deletedAt: null, anonymizedAt: null },
    include: { company: true },
  });
  if (!p) return null;
  const last = await prisma.accessRecord.findFirst({
    where: { personId: p.id, deletedAt: null },
    orderBy: { entryAt: "desc" },
  });
  const photoRecord = await prisma.evidence.findFirst({
    where: {
      kind: "PERSON_PHOTO",
      entityType: "AccessRecord",
      purgedAt: null,
      entityId: { in: (await prisma.accessRecord.findMany({ where: { personId: p.id }, select: { id: true }, orderBy: { entryAt: "desc" }, take: 20 })).map((r) => r.id) },
    },
    orderBy: { createdAt: "desc" },
  });
  const urls = photoRecord ? await latestEvidenceUrls("AccessRecord", [photoRecord.entityId]) : null;
  return {
    personId: p.id,
    type: p.type,
    fullName: p.fullName,
    companyId: p.companyId,
    companyName: p.company?.legalName ?? null,
    photoUrl: photoRecord ? (urls?.get(photoRecord.entityId)?.PERSON_PHOTO ?? null) : null,
    lastVisitAt: last?.entryAt ?? null,
    lastHostId: last?.hostEmployeeId ?? null,
    lastReasonId: last?.reasonId ?? null,
  };
}

export interface VisitPrefill {
  visitId: string;
  visitorName: string;
  companyId: string | null;
  companyName: string | null;
  hostEmployeeId: string;
  hostName: string;
  reasonId: string | null;
  scheduledStart: Date;
  scheduledEnd: Date;
  personId: string | null;
  idTypeId: string | null;
  idNumber: string | null;
}

/** Cita pre-registrada por token de QR. Ventana: 2 h antes del inicio hasta el fin. */
export async function findVisitByToken(siteId: string, token: string, sig: string | null | "trusted" = "trusted"): Promise<VisitPrefill | { error: string }> {
  const v = await prisma.visit.findUnique({ where: { qrToken: token }, include: { hostEmployee: true, company: true, person: true } });
  if (!v) return { error: "El código QR no corresponde a ninguna cita." };
  // SEC-023: un QR escaneado debe traer firma válida (salvo citas anteriores); "trusted" = búsqueda interna
  if (sig !== "trusted" && !(await visitSignatureOk(v, sig, siteId))) return { error: "Código QR de cita no válido." };
  if (v.siteId !== siteId) return { error: "La cita es para otro sitio." };
  if (v.status === "CANCELLED") return { error: "La cita fue cancelada." };
  if (v.status !== "SCHEDULED") return { error: "La cita ya fue utilizada." };
  const now = Date.now();
  if (now < v.scheduledStart.getTime() - 2 * 3600_000) return { error: "Aún no es el horario de la cita." };
  if (now > v.scheduledEnd.getTime()) return { error: "La cita ya venció." };
  return {
    visitId: v.id,
    visitorName: v.visitorName,
    companyId: v.companyId,
    companyName: v.company?.legalName ?? v.visitorCompanyName,
    hostEmployeeId: v.hostEmployeeId,
    hostName: v.hostEmployee.fullName,
    reasonId: v.reasonId,
    scheduledStart: v.scheduledStart,
    scheduledEnd: v.scheduledEnd,
    personId: v.personId,
    idTypeId: v.person?.idTypeId ?? null,
    idNumber: v.person?.idNumber ?? null,
  };
}

export type ScanResult =
  | { kind: "visit"; visit: VisitPrefill }
  | { kind: "employee"; employeeId: string; name: string; employeeNumber: string; insideRecordId: string | null; terminated: boolean }
  | { kind: "record"; recordId: string }
  | { kind: "person"; personId: string; name: string; insideRecordId: string | null }
  | { kind: "goto"; href: string; label: string }
  | { kind: "none"; message: string };

/** Interpreta lo que el guardia escaneó o tecleó: QR de cita, gafete de empleado, folio de gafete o identificación. */
export async function resolveScan(siteId: string, raw: string): Promise<ScanResult> {
  const scan = classifyScan(raw);
  const value = scan.kind === "visit" ? scan.token : scan.value;
  if (!value) return { kind: "none", message: "Escribe o escanea un código." };

  const visitToken = scan.kind === "visit" ? scan.token : /^[a-f0-9]{32}$/i.test(value) ? value.toLowerCase() : null;
  if (visitToken) {
    const v = await findVisitByToken(siteId, visitToken, scan.kind === "visit" ? scan.sig : null);
    if ("error" in v) return { kind: "none", message: v.error };
    return { kind: "visit", visit: v };
  }

  const found = await resolveEmployeeCode(value, siteId);
  if (found && "error" in found) return { kind: "none", message: found.error };
  const emp = found ? await prisma.employee.findUnique({ where: { id: found.employeeId } }) : null;
  if (emp) {
    const open = await prisma.accessRecord.findFirst({
      where: { employeeId: emp.id, siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null },
      select: { id: true },
    });
    return {
      kind: "employee",
      employeeId: emp.id,
      name: emp.fullName,
      employeeNumber: emp.employeeNumber,
      insideRecordId: open?.id ?? null,
      terminated: emp.status === "TERMINATED",
    };
  }

  const byBadge = await prisma.accessRecord.findFirst({
    where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null, badge: { folio: { equals: value, mode: "insensitive" } } },
    select: { id: true },
  });
  if (byBadge) return { kind: "record", recordId: byBadge.id };

  const person = await prisma.person.findFirst({
    where: { idNumber: { equals: normalizeCode(value), mode: "insensitive" }, deletedAt: null },
  });
  if (person) {
    const open = await prisma.accessRecord.findFirst({
      where: { personId: person.id, siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null },
      select: { id: true },
    });
    return { kind: "person", personId: person.id, name: person.fullName, insideRecordId: open?.id ?? null };
  }

  const unit = await resolveUnit(siteId, value);
  if (unit) return unit;

  // Cita de hoy por nombre del visitante (si olvidó el QR)
  if (value.length >= 4) {
    const now = new Date();
    const candidates = await prisma.visit.findMany({
      where: {
        siteId,
        status: "SCHEDULED",
        visitorName: { contains: value, mode: "insensitive" },
        scheduledStart: { lte: new Date(now.getTime() + 2 * 3600_000) },
        scheduledEnd: { gte: now },
      },
      select: { qrToken: true },
      take: 2,
    });
    if (candidates.length === 1) {
      const v = await findVisitByToken(siteId, candidates[0]!.qrToken);
      if (!("error" in v)) return { kind: "visit", visit: v };
    }
    if (candidates.length > 1) return { kind: "none", message: "Hay varias citas con ese nombre; escribe el nombre completo o escanea el QR." };
  }
  return { kind: "none", message: "No se encontró ningún empleado, gafete, cita, identificación, placa, económico o embarque con ese código." };
}

/**
 * Búsqueda de unidades: placas o económico de vehículo ligero dentro, utilitario fuera,
 * tracto/remolque/contenedor/embarque de carga dentro y remolques en patio.
 */
async function resolveUnit(siteId: string, value: string): Promise<ScanResult | null> {
  const norm = normalizeCode(value);
  if (norm.length < 3) return null;
  const eq = { equals: value, mode: "insensitive" as const };
  const open = { in: ["OPEN", "EXIT_BLOCKED"] as ("OPEN" | "EXIT_BLOCKED")[] };

  const cargo = await prisma.cargoAccess.findFirst({
    where: {
      siteId,
      status: open,
      deletedAt: null,
      OR: [
        { tractorPlate: norm },
        { tractorEconomic: eq },
        { entryTrailerPlate: norm },
        { entryTrailerEconomic: eq },
        { containerNumber: norm },
        { shipmentCode: eq },
      ],
    },
    select: { id: true, tractorEconomic: true, tractorPlate: true },
  });
  if (cargo) return { kind: "goto", href: `/caseta/carga/${cargo.id}`, label: `Tracto ${cargo.tractorEconomic ?? cargo.tractorPlate}` };

  const va = await prisma.vehicleAccess.findFirst({ where: { siteId, plate: norm, status: "OPEN", deletedAt: null }, select: { id: true, plate: true } });
  if (va) return { kind: "goto", href: `/caseta/vehiculo/salida/${va.id}`, label: `Vehículo ${va.plate}` };

  const vehicle = await prisma.vehicle.findFirst({
    where: { deletedAt: null, OR: [{ plate: norm }, { economicNumber: eq }] },
    orderBy: { updatedAt: "desc" },
    select: { id: true, plate: true, category: true },
  });
  if (vehicle && (vehicle.category === "COMPANY_UTILITY" || vehicle.category === "COMPANY_PICKUP")) {
    const trip = await prisma.utilityTrip.findFirst({ where: { vehicleId: vehicle.id, siteId, status: "OPEN", deletedAt: null }, select: { id: true } });
    return trip
      ? { kind: "goto", href: `/caseta/utilitario/regreso/${trip.id}`, label: `Regreso de utilitario ${vehicle.plate}` }
      : { kind: "goto", href: `/caseta/utilitario/salida?vehiculo=${vehicle.id}`, label: `Salida de utilitario ${vehicle.plate}` };
  }

  const yard = await prisma.yardStay.findFirst({
    where: { siteId, status: "IN_YARD", trailer: { OR: [{ economicNumber: eq }, { plate: norm }, { containerNumber: norm }] } },
    select: { trailer: { select: { economicNumber: true } } },
  });
  if (yard) return { kind: "goto", href: `/caseta/patio?q=${encodeURIComponent(yard.trailer.economicNumber)}`, label: `Remolque ${yard.trailer.economicNumber} en patio` };

  // Vehículo ligero conocido que no está dentro: entrada con datos precargados
  if (vehicle && vehicle.category !== "TRACTOR") return { kind: "goto", href: `/caseta/vehiculo/entrada?placa=${encodeURIComponent(vehicle.plate)}`, label: `Entrada de vehículo ${vehicle.plate}` };
  return null;
}

/** Movimientos recientes de la caseta (para la pantalla principal). */
export async function recentMovements(checkpointId: string, take = 8) {
  const rows = await prisma.accessRecord.findMany({
    where: { OR: [{ entryCheckpointId: checkpointId }, { exitCheckpointId: checkpointId }], deletedAt: null },
    orderBy: { updatedAt: "desc" },
    take,
    select: { id: true, fullNameSnapshot: true, personType: true, status: true, entryAt: true, exitAt: true, exitCheckpointId: true },
  });
  return rows.map((r) => {
    const isExit = r.status === "CLOSED" && r.exitCheckpointId === checkpointId;
    return { id: r.id, name: r.fullNameSnapshot, personType: r.personType, status: r.status, kind: isExit ? ("exit" as const) : ("entry" as const), at: isExit ? r.exitAt! : r.entryAt };
  });
}

export async function findVisitById(siteId: string, visitId: string): Promise<VisitPrefill | { error: string }> {
  const v = await prisma.visit.findFirst({ where: { id: visitId }, select: { qrToken: true } });
  if (!v) return { error: "La cita no existe." };
  return findVisitByToken(siteId, v.qrToken);
}
