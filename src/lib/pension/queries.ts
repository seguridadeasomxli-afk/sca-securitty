import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, withSiteScope } from "@/lib/db";
import { latestEvidenceUrls } from "@/lib/storage";
import { maskTail } from "@/lib/mask";
import { normalizePlate } from "@/lib/vehicles/rules";
import { ACTIVE_CALL, PENSION_OPEN } from "./service";

export interface PensionRow {
  id: string;
  kind: "UNIT_WITH_DRIVER" | "TRAILER_ONLY";
  status: string;
  tractorEconomic: string | null;
  tractorPlate: string | null;
  trailerEconomic: string | null;
  trailerPlate: string | null;
  containerNumber: string | null;
  carrier: string;
  driverName: string | null;
  movement: string;
  operation: string;
  shipmentCode: string | null;
  loaded: boolean;
  location: string | null;
  sealCount: number;
  arrivedAt: Date;
  minutes: number;
  call: { id: string; status: string; priority: string; dock: string; requestedAt: Date } | null;
}

function searchWhere(q: string | undefined): Prisma.PensionStayWhereInput {
  const t = q?.trim();
  if (!t) return {};
  const norm = normalizePlate(t);
  return {
    OR: [
      ...(norm ? [{ tractorPlate: { contains: norm } }, { trailerPlate: { contains: norm } }, { containerNumber: { contains: norm } }] : []),
      { tractorEconomic: { contains: t, mode: "insensitive" } },
      { trailerEconomic: { contains: t, mode: "insensitive" } },
      { shipmentCode: { contains: t, mode: "insensitive" } },
      { driverName: { contains: t, mode: "insensitive" } },
      { carrierSnapshot: { contains: t, mode: "insensitive" } },
    ],
  };
}

/** Inventario del patio pensión (lo que sigue físicamente en espera), las urgentes y llamadas primero. */
export async function pensionInventory(siteId: string, opts: { q?: string; take?: number } = {}): Promise<PensionRow[]> {
  const rows = await withSiteScope([siteId], () =>
    prisma.pensionStay.findMany({
      where: { siteId, status: { in: [...PENSION_OPEN] }, ...searchWhere(opts.q) },
      include: {
        movementType: true,
        operationType: true,
        _count: { select: { seals: true } },
        calls: { where: { status: { in: [...ACTIVE_CALL] } }, include: { dock: true }, take: 1 },
      },
      orderBy: { arrivedAt: "asc" },
      take: opts.take ?? 300,
    }),
  );
  const now = Date.now();
  return rows
    .map((r) => {
      const c = r.calls[0];
      return {
        id: r.id,
        kind: r.kind,
        status: r.status,
        tractorEconomic: r.tractorEconomic,
        tractorPlate: r.tractorPlate,
        trailerEconomic: r.trailerEconomic,
        trailerPlate: r.trailerPlate,
        containerNumber: r.containerNumber,
        carrier: r.carrierSnapshot,
        driverName: r.driverName,
        movement: r.movementType.name,
        operation: r.operationType.name,
        shipmentCode: r.shipmentCode,
        loaded: r.loaded,
        location: r.location,
        sealCount: r._count.seals,
        arrivedAt: r.arrivedAt,
        minutes: Math.floor((now - r.arrivedAt.getTime()) / 60_000),
        call: c ? { id: c.id, status: c.status, priority: c.priority, dock: c.dock.name, requestedAt: c.requestedAt } : null,
      };
    })
    .sort((a, b) => Number(!!b.call) - Number(!!a.call) || Number(b.call?.priority === "URGENT") - Number(a.call?.priority === "URGENT"));
}

export async function pensionCounts(siteId: string) {
  // En serie: dentro de withSiteScope todas las consultas comparten la conexión de la transacción
  const [waiting, called] = await withSiteScope([siteId], async () => [
    await prisma.pensionStay.count({ where: { siteId, status: { in: [...PENSION_OPEN] } } }),
    await prisma.dockCall.count({ where: { siteId, status: { in: [...ACTIVE_CALL] } } }),
  ]);
  return { waiting, called };
}

/** Detalle para la caseta pensión (el guardia sí ve al operador; la licencia va enmascarada). */
export async function pensionStayDetail(siteId: string, id: string) {
  const s = await withSiteScope([siteId], () =>
    prisma.pensionStay.findFirst({
      where: { id, siteId },
      include: {
        movementType: true,
        operationType: true,
        seals: { orderBy: { recordedAt: "asc" } },
        arrivalCheckpoint: true,
        arrivalUser: { select: { name: true } },
        departureUser: { select: { name: true } },
        calls: { include: { dock: true, requestedBy: { select: { name: true } } }, orderBy: { requestedAt: "desc" } },
      },
    }),
  );
  if (!s) return null;
  const [photos, sealPhotos] = await Promise.all([latestEvidenceUrls("PensionStay", [s.id]), latestEvidenceUrls("PensionSeal", s.seals.map((x) => x.id))]);
  return {
    ...s,
    licenseNumber: s.licenseNumber ? maskTail(s.licenseNumber) : null,
    driverPhoto: photos.get(s.id)?.PERSON_PHOTO ?? null,
    // Los números de sello sí se muestran aquí: los capturó este patio. En la caseta de carga se capturan a ciegas (D-030).
    seals: s.seals.map((x) => ({ id: x.id, number: x.number, type: x.type, position: x.position, photo: sealPhotos.get(x.id)?.SEAL_PHOTO ?? null })),
  };
}
export type PensionStayDetail = NonNullable<Awaited<ReturnType<typeof pensionStayDetail>>>;
