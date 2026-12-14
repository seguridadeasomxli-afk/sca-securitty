import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { stayLevel, type StayLevel } from "@/lib/access/rules";
import { latestEvidenceUrls } from "@/lib/storage";
import { isTripOverdue, normalizePlate, pickVehicleRule } from "./rules";

export interface VehicleInsideRow {
  id: string;
  plate: string;
  category: string;
  description: string;
  driverName: string;
  occupantNames: string[];
  parkingSpot: string | null;
  entryAt: Date;
  entryCheckpoint: string;
  minutes: number;
  level: StayLevel;
  photoUrl: string | null;
}

export async function vehiclesInside(siteId: string, opts: { q?: string; take?: number; category?: string } = {}): Promise<VehicleInsideRow[]> {
  const q = opts.q?.trim();
  const where: Prisma.VehicleAccessWhereInput = {
    siteId,
    status: "OPEN",
    deletedAt: null,
    ...(opts.category ? { category: opts.category as Prisma.EnumVehicleCategoryFilter["equals"] } : {}),
    ...(q
      ? {
          OR: [
            { plate: { contains: normalizePlate(q) || q } },
            { driverName: { contains: q, mode: "insensitive" } },
            { occupantNames: { has: q } },
            { make: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, rules] = await Promise.all([
    prisma.vehicleAccess.findMany({ where, include: { entryCheckpoint: true }, orderBy: { entryAt: "asc" }, take: opts.take ?? 300 }),
    prisma.overstayRule.findMany({ where: { active: true, vehicleCategory: { not: null } } }),
  ]);
  const photos = await latestEvidenceUrls("VehicleAccess", rows.map((r) => r.id));
  const now = Date.now();
  return rows.map((r) => {
    const minutes = Math.floor((now - r.entryAt.getTime()) / 60_000);
    return {
      id: r.id,
      plate: r.plate,
      category: r.category,
      description: [r.make, r.model, r.color].filter(Boolean).join(" "),
      driverName: r.driverName,
      occupantNames: r.occupantNames,
      parkingSpot: r.parkingSpot,
      entryAt: r.entryAt,
      entryCheckpoint: r.entryCheckpoint.name,
      minutes,
      level: stayLevel(minutes, pickVehicleRule(rules, siteId, r.category)),
      photoUrl: photos.get(r.id)?.VEHICLE_PHOTO ?? null,
    };
  });
}

export async function vehicleCounts(siteId: string): Promise<Record<string, number>> {
  const g = await prisma.vehicleAccess.groupBy({
    by: ["category"],
    where: { siteId, status: "OPEN", deletedAt: null },
    _count: { _all: true },
  });
  return Object.fromEntries(g.map((x) => [x.category, x._count._all]));
}

/** Datos para autocompletar la entrada por placas. */
export async function vehicleLookup(plateRaw: string) {
  const plate = normalizePlate(plateRaw);
  if (plate.length < 4) return null;
  const v = await prisma.vehicle.findFirst({
    where: { plate, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    include: { ownerEmployee: true, ownerPerson: true, company: true },
  });
  const last = await prisma.vehicleAccess.findFirst({ where: { plate, deletedAt: null }, orderBy: { entryAt: "desc" } });
  if (!v && !last) return null;
  return {
    plate,
    vehicleId: v?.id ?? null,
    category: v?.category ?? last?.category ?? null,
    plateState: v?.plateState ?? last?.plateState ?? null,
    make: v?.make ?? last?.make ?? null,
    model: v?.model ?? last?.model ?? null,
    color: v?.color ?? last?.color ?? null,
    vehicleType: v?.vehicleType ?? last?.vehicleType ?? null,
    ownerEmployee: v?.ownerEmployee ? { number: v.ownerEmployee.employeeNumber, name: v.ownerEmployee.fullName } : null,
    owner: v?.ownerPerson?.fullName ?? v?.ownerEmployee?.fullName ?? v?.company?.legalName ?? null,
    lastDriver: last?.driverName ?? null,
  };
}
export type VehicleLookup = NonNullable<Awaited<ReturnType<typeof vehicleLookup>>>;

/** Personas dentro del sitio que aún no están en un vehículo (para elegir conductor/acompañantes). */
export async function peopleForVehicle(siteId: string, q: string) {
  const term = q.trim();
  if (term.length < 2) return [];
  const rows = await prisma.accessRecord.findMany({
    where: {
      siteId,
      status: "OPEN",
      deletedAt: null,
      cargoAccessId: null,
      OR: [{ vehicleAccessId: null }, { vehicleAccess: { status: { not: "OPEN" } } }],
      AND: [
        {
          OR: [
            { fullNameSnapshot: { contains: term, mode: "insensitive" } },
            { companySnapshot: { contains: term, mode: "insensitive" } },
            { badge: { folio: { equals: term, mode: "insensitive" } } },
          ],
        },
      ],
    },
    include: { badge: true },
    orderBy: { entryAt: "desc" },
    take: 8,
  });
  return rows.map((r) => ({
    id: r.id,
    label: r.fullNameSnapshot,
    detail: [r.companySnapshot, r.badge?.folio ? `gafete ${r.badge.folio}` : null].filter(Boolean).join(" · "),
  }));
}

// --- Utilitarios ---------------------------------------------------------------------------

export async function utilityVehicles(siteCode: string) {
  const rows = await prisma.vehicle.findMany({
    where: { deletedAt: null, active: true, category: { in: ["COMPANY_UTILITY", "COMPANY_PICKUP"] } },
    include: {
      responsibleEmployee: true,
      utilityTrips: { where: { status: "OPEN", deletedAt: null }, take: 1 },
    },
    orderBy: { economicNumber: "asc" },
  });
  // Primero los del sitio (el económico lleva el código del sitio: U-MXL-01)
  const mine = (v: (typeof rows)[number]) => (v.economicNumber ?? "").toUpperCase().includes(`-${siteCode}-`);
  return rows
    .sort((a, b) => Number(mine(b)) - Number(mine(a)))
    .map((v) => ({
      id: v.id,
      label: `${v.economicNumber ?? "Sin económico"} · ${v.plate}`,
      detail: [v.make, v.model, v.assignedArea, v.responsibleEmployee?.fullName].filter(Boolean).join(" · "),
      out: v.utilityTrips.length > 0,
      responsibleNumber: v.responsibleEmployee?.employeeNumber ?? null,
    }));
}

export async function lastOdometer(vehicleId: string): Promise<number | null> {
  const t = await prisma.utilityTrip.findFirst({ where: { vehicleId, odometerIn: { not: null }, deletedAt: null }, orderBy: { returnedAt: "desc" } });
  return t?.odometerIn ?? null;
}

export async function openUtilityTrips(siteId: string) {
  const rows = await prisma.utilityTrip.findMany({
    where: { siteId, status: "OPEN", deletedAt: null },
    include: { vehicle: true, responsibleEmployee: true },
    orderBy: { departedAt: "asc" },
  });
  const now = new Date();
  return rows.map((t) => ({
    id: t.id,
    vehicle: `${t.vehicle.economicNumber ?? ""} · ${t.vehicle.plate}`.replace(/^ · /, ""),
    plate: t.vehicle.plate,
    responsible: t.responsibleEmployee.fullName,
    destination: t.destination,
    departedAt: t.departedAt,
    expectedReturnAt: t.expectedReturnAt,
    overdue: isTripOverdue(t.expectedReturnAt, now),
    odometerOut: t.odometerOut,
    fuelOut: t.fuelOut,
  }));
}
