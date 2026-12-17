import "server-only";
import { systemOptions } from "@/lib/custom-catalogs/service";
import { SEAL_TYPE, TRAILER_TYPE } from "@/lib/labels";
import { availableValues } from "@/lib/catalogs/values";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { stayLevel, type StayLevel } from "@/lib/access/rules";
import { latestEvidenceUrls } from "@/lib/storage";
import { normalizePlate, pickVehicleRule } from "@/lib/vehicles/rules";

export interface CargoInsideRow {
  id: string;
  status: string;
  tractorEconomic: string | null;
  tractorPlate: string;
  trailerEconomic: string | null;
  containerNumber: string | null;
  carrier: string;
  driverName: string;
  movement: string;
  operation: string;
  shipmentCode: string | null;
  loadedOnEntry: boolean;
  dock: string | null;
  dockStage: "none" | "assigned" | "at_dock" | "released";
  entryAt: Date;
  minutes: number;
  level: StayLevel;
  blockedReason: string | null;
}

export async function cargoInside(siteId: string, opts: { q?: string; take?: number } = {}): Promise<CargoInsideRow[]> {
  const q = opts.q?.trim();
  const norm = q ? normalizePlate(q) : "";
  const where: Prisma.CargoAccessWhereInput = {
    siteId,
    status: { in: ["OPEN", "EXIT_BLOCKED"] },
    deletedAt: null,
    ...(q
      ? {
          OR: [
            ...(norm ? [{ tractorPlate: { contains: norm } }, { entryTrailerPlate: { contains: norm } }, { containerNumber: { contains: norm } }] : []),
            { tractorEconomic: { contains: q, mode: "insensitive" } },
            { entryTrailerEconomic: { contains: q, mode: "insensitive" } },
            { shipmentCode: { contains: q, mode: "insensitive" } },
            { driverName: { contains: q, mode: "insensitive" } },
            { carrierSnapshot: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [rows, rules] = await Promise.all([
    prisma.cargoAccess.findMany({
      where,
      include: { movementType: true, operationType: true, dock: true },
      orderBy: [{ status: "desc" }, { entryAt: "asc" }],
      take: opts.take ?? 300,
    }),
    prisma.overstayRule.findMany({ where: { active: true, vehicleCategory: "TRACTOR" } }),
  ]);
  const rule = pickVehicleRule(rules, siteId, "TRACTOR");
  const now = Date.now();
  return rows.map((r) => {
    const minutes = Math.floor((now - r.entryAt.getTime()) / 60_000);
    return {
      id: r.id,
      status: r.status,
      tractorEconomic: r.tractorEconomic,
      tractorPlate: r.tractorPlate,
      trailerEconomic: r.entryTrailerEconomic,
      containerNumber: r.containerNumber,
      carrier: r.carrierSnapshot,
      driverName: r.driverName,
      movement: r.movementType.name,
      operation: r.operationType.name,
      shipmentCode: r.shipmentCode,
      loadedOnEntry: r.loadedOnEntry,
      dock: r.dock?.name ?? null,
      dockStage: r.dockReleasedAt ? "released" : r.dockArrivalAt ? "at_dock" : r.dockId ? "assigned" : "none",
      entryAt: r.entryAt,
      minutes,
      level: stayLevel(minutes, rule),
      blockedReason: r.blockedReason,
    };
  });
}

export async function cargoCounts(siteId: string) {
  const [units, blocked, yard] = await Promise.all([
    prisma.cargoAccess.count({ where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null } }),
    prisma.cargoAccess.count({ where: { siteId, status: "EXIT_BLOCKED", deletedAt: null } }),
    prisma.yardStay.count({ where: { siteId, status: "IN_YARD" } }),
  ]);
  return { units, blocked, yard };
}

export interface YardRow {
  id: string;
  trailerId: string;
  economic: string;
  plate: string | null;
  type: string;
  containerNumber: string | null;
  carrier: string | null;
  loaded: boolean;
  operation: string | null;
  location: string | null;
  arrivedAt: Date;
  minutes: number;
  seals: string[];
}

export async function yardInventory(siteId: string, opts: { q?: string; loaded?: boolean } = {}): Promise<YardRow[]> {
  const q = opts.q?.trim();
  const norm = q ? normalizePlate(q) : "";
  const rows = await prisma.yardStay.findMany({
    where: {
      siteId,
      status: "IN_YARD",
      ...(opts.loaded === undefined ? {} : { loaded: opts.loaded }),
      ...(q
        ? {
            OR: [
              { trailer: { economicNumber: { contains: q, mode: "insensitive" } } },
              ...(norm ? [{ trailer: { plate: { contains: norm } } }, { trailer: { containerNumber: { contains: norm } } }] : []),
              { location: { contains: q, mode: "insensitive" } },
              { trailer: { company: { legalName: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    },
    include: { trailer: { include: { company: true } }, operationType: true, arrivalCargoAccess: { include: { seals: { where: { phase: { in: ["LOADING", "ENTRY"] } } } } } },
    orderBy: { arrivedAt: "asc" },
  });
  const now = Date.now();
  return rows.map((y) => {
    const seals = y.arrivalCargoAccess?.seals ?? [];
    const loading = seals.filter((s) => s.phase === "LOADING");
    return {
      id: y.id,
      trailerId: y.trailerId,
      economic: y.trailer.economicNumber,
      plate: y.trailer.plate,
      type: y.trailer.type,
      containerNumber: y.trailer.containerNumber,
      carrier: y.trailer.company?.tradeName ?? y.trailer.company?.legalName ?? null,
      loaded: y.loaded,
      operation: y.operationType?.name ?? null,
      location: y.location,
      arrivedAt: y.arrivedAt,
      minutes: Math.floor((now - y.arrivedAt.getTime()) / 60_000),
      seals: y.loaded ? (loading.length ? loading : seals).map((s) => s.number) : [],
    };
  });
}

export async function cargoFormOptions(siteId: string, checkpointId?: string | null) {
  const [carriers, movements, operations, docks, idTypes] = await Promise.all([
    prisma.company.findMany({ where: { deletedAt: null, type: "CARRIER", status: { not: "INACTIVE" } }, orderBy: { legalName: "asc" } }),
    availableValues("tipos-movimiento", { siteId, checkpointId }),
    availableValues("tipos-operacion", { siteId, checkpointId }),
    prisma.dock.findMany({ where: { siteId, active: true, deletedAt: null }, orderBy: { code: "asc" } }),
    availableValues("tipos-identificacion", { siteId, checkpointId }),
  ]);
  const [sealTypes, trailerTypes] = await Promise.all([systemOptions("tipo_sello", SEAL_TYPE), systemOptions("tipo_remolque", TRAILER_TYPE)]);
  return {
    sealTypes,
    trailerTypes,
    carriers: carriers.map((c) => ({ id: c.id, label: c.tradeName ?? c.legalName, detail: `${c.legalName} · ${c.rfc}${c.status === "SUSPENDED" ? " · SUSPENDIDA" : ""}` })),
    movements: movements.map((m) => ({ id: m.id, code: m.behavior ?? m.code ?? "", name: m.name })),
    operations: operations.map((o) => ({ id: o.id, code: o.code, name: o.name })),
    docks: docks.map((d) => ({ id: d.id, name: d.name })),
    idTypes: idTypes.map((t) => ({ id: t.id, name: t.name })),
  };
}
export type CargoFormOptions = Awaited<ReturnType<typeof cargoFormOptions>>;

/** Autocompletado por licencia federal. */
export async function driverLookup(licenseRaw: string) {
  const license = normalizePlate(licenseRaw);
  if (license.length < 5) return null;
  const p = await prisma.driverProfile.findFirst({ where: { licenseNumber: license }, include: { person: { include: { company: true } } } });
  if (!p || p.person.deletedAt || p.person.anonymizedAt) return null;
  const last = await prisma.cargoAccess.findFirst({ where: { driverPersonId: p.personId, deletedAt: null }, orderBy: { entryAt: "desc" } });
  const photo = last
    ? ((await latestEvidenceUrls("AccessRecord", (await prisma.accessRecord.findMany({ where: { cargoAccessId: last.id, personId: p.personId }, select: { id: true } })).map((r) => r.id))).values().next().value?.PERSON_PHOTO ?? null)
    : null;
  return {
    personId: p.personId,
    fullName: p.person.fullName,
    licenseType: p.licenseType,
    licenseExpiresAt: p.licenseExpiresAt.toISOString().slice(0, 10),
    carrierId: p.person.companyId,
    lastTractorPlate: last?.tractorPlate ?? null,
    lastTractorEconomic: last?.tractorEconomic ?? null,
    photoUrl: photo,
  };
}
export type DriverLookup = NonNullable<Awaited<ReturnType<typeof driverLookup>>>;

/** Autocompletado de tracto por placas o económico. */
export async function tractorLookup(term: string) {
  const t = term.trim();
  if (t.length < 3) return null;
  const v = await prisma.vehicle.findFirst({
    where: { deletedAt: null, category: "TRACTOR", OR: [{ plate: normalizePlate(t) }, { economicNumber: { equals: t, mode: "insensitive" } }] },
    include: { company: true },
    orderBy: { updatedAt: "desc" },
  });
  if (!v) return null;
  return { plate: v.plate, plateState: v.plateState, economic: v.economicNumber, carrierId: v.companyId };
}

/** Autocompletado de remolque por económico, placas o contenedor. */
export async function trailerLookup(term: string) {
  const t = term.trim();
  if (t.length < 3) return null;
  const n = normalizePlate(t);
  const tr = await prisma.trailer.findFirst({
    where: { deletedAt: null, OR: [{ economicNumber: { equals: t, mode: "insensitive" } }, { plate: n }, { containerNumber: n }] },
    include: { currentSite: true },
    orderBy: { updatedAt: "desc" },
  });
  if (!tr) return null;
  return { economic: tr.economicNumber, plate: tr.plate, type: tr.type, containerNumber: tr.containerNumber, carrierId: tr.companyId, inYard: tr.yardStatus === "IN_YARD" ? (tr.currentSite?.name ?? "patio") : null };
}

export async function shipmentLookup(siteId: string, code: string) {
  const s = await prisma.shipment.findUnique({ where: { siteId_code: { siteId, code: code.trim().toUpperCase() } }, include: { operationType: true } });
  if (!s) return null;
  return { code: s.code, customerRef: s.customerRef, bolNumber: s.bolNumber, operationTypeId: s.operationTypeId, documentedSeals: s.documentedSeals };
}

/** Detalle completo de una unidad de carga con evidencias firmadas. */
export async function cargoDetail(id: string) {
  const ca = await prisma.cargoAccess.findFirst({
    where: { id, deletedAt: null },
    include: {
      site: true,
      movementType: true,
      operationType: true,
      dock: true,
      entryCheckpoint: true,
      exitCheckpoint: true,
      entryUser: true,
      exitUser: true,
      entryTrailer: true,
      exitTrailer: true,
      shipment: true,
      seals: { include: { recordedBy: true }, orderBy: [{ recordedAt: "asc" }] },
      inspections: { include: { performedBy: true, items: { orderBy: { point: "asc" } } }, orderBy: { performedAt: "asc" } },
      occupants: { orderBy: { entryAt: "asc" } },
      alerts: { orderBy: { createdAt: "asc" } },
      yardArrivals: true,
    },
  });
  if (!ca) return null;
  const itemIds = ca.inspections.flatMap((i) => i.items.map((it) => it.id));
  const [sealPhotos, itemPhotos, personPhotos, cargoPhotos, auths] = await Promise.all([
    latestEvidenceUrls("Seal", ca.seals.map((s) => s.id)),
    latestEvidenceUrls("InspectionItem", itemIds),
    latestEvidenceUrls("AccessRecord", ca.occupants.map((o) => o.id)),
    latestEvidenceUrls("CargoAccess", [ca.id]),
    prisma.exceptionAuthorization.findMany({ where: { entityType: "CargoAccess", entityId: ca.id }, include: { grantedBy: true, requestedBy: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const driverRec = ca.occupants.find((o) => o.personId === ca.driverPersonId) ?? ca.occupants[0];
  return {
    ca,
    driverPhotoUrl: (driverRec && personPhotos.get(driverRec.id)?.PERSON_PHOTO) ?? cargoPhotos.get(ca.id)?.PERSON_PHOTO ?? null,
    sealPhoto: (sealId: string) => sealPhotos.get(sealId)?.SEAL_PHOTO ?? null,
    itemPhoto: (itemId: string) => itemPhotos.get(itemId)?.INSPECTION_PHOTO ?? null,
    authorizations: auths,
  };
}
export type CargoDetail = NonNullable<Awaited<ReturnType<typeof cargoDetail>>>;
