import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma, withSiteScope } from "@/lib/db";
import { sitesWithAction } from "@/lib/modules/guards";
import { ACTIVE_CALL, PENSION_OPEN } from "./service";

/**
 * Monitor de embarques (docs/PATIO_PENSION.md §3): solo información operativa del sitio. Nunca datos
 * personales: ni nombre del operador, ni licencia, ni identificaciones (las consultas no los seleccionan).
 */

export interface ShippingCall {
  id: string;
  status: string;
  priority: string;
  dockId: string;
  dock: string;
  note: string | null;
  requestedAt: Date;
  minutes: number;
}

export interface ShippingPensionRow {
  id: string;
  kind: string;
  tractorEconomic: string | null;
  tractorPlate: string | null;
  trailerEconomic: string | null;
  containerNumber: string | null;
  carrier: string;
  movement: string;
  operation: string;
  shipmentCode: string | null;
  customerRef: string | null;
  loaded: boolean;
  minutes: number;
  call: ShippingCall | null;
}

export interface ShippingPlantRow {
  id: string;
  tractorEconomic: string | null;
  trailerEconomic: string | null;
  carrier: string;
  movement: string;
  shipmentCode: string | null;
  dock: string | null;
  status: string;
  minutesInside: number;
  minutesAtDock: number | null;
  fromPension: boolean;
}

export interface ShippingDock {
  id: string;
  name: string;
  state: "free" | "occupied" | "called";
  occupant: string | null;
  calls: string[];
}

/** Sitios que el usuario puede ver en el monitor de embarques (permiso + módulo activo). */
export async function shippingSites(user: CurrentUser, requested?: string | null) {
  const all = await prisma.site.findMany({
    where: { deletedAt: null, active: true, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, timezone: true },
  });
  const on = new Set(await sitesWithAction(user, all.map((s) => s.id), "dock_calls.view"));
  const available = all.filter((s) => on.has(s.id));
  const selected = available.find((s) => s.id === requested) ?? available[0] ?? null;
  return { available, selected };
}

export async function shippingBoard(siteId: string) {
  const now = Date.now();
  const mins = (d: Date) => Math.max(0, Math.floor((now - d.getTime()) / 60_000));
  const [stays, cargo, docks, calls] = await withSiteScope([siteId], async () => [
    await prisma.pensionStay.findMany({
      where: { siteId, status: { in: [...PENSION_OPEN] } },
      select: {
        id: true,
        kind: true,
        tractorEconomic: true,
        tractorPlate: true,
        trailerEconomic: true,
        containerNumber: true,
        carrierSnapshot: true,
        shipmentCode: true,
        customerRef: true,
        loaded: true,
        arrivedAt: true,
        movementType: { select: { name: true } },
        operationType: { select: { name: true } },
      },
      orderBy: { arrivedAt: "asc" },
      take: 300,
    }),
    await prisma.cargoAccess.findMany({
      where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null },
      select: {
        id: true,
        tractorEconomic: true,
        entryTrailerEconomic: true,
        carrierSnapshot: true,
        shipmentCode: true,
        status: true,
        entryAt: true,
        dockId: true,
        dockArrivalAt: true,
        dockReleasedAt: true,
        dock: { select: { name: true } },
        movementType: { select: { name: true } },
        dockCall: { select: { id: true } },
      },
      orderBy: { entryAt: "asc" },
      take: 300,
    }),
    await prisma.dock.findMany({ where: { siteId, active: true, deletedAt: null }, orderBy: { code: "asc" }, select: { id: true, name: true } }),
    await prisma.dockCall.findMany({
      where: { siteId, status: { in: [...ACTIVE_CALL] } },
      select: { id: true, status: true, priority: true, note: true, requestedAt: true, dockId: true, pensionStayId: true, dock: { select: { name: true } }, pensionStay: { select: { tractorEconomic: true, trailerEconomic: true } } },
    }),
  ] as const);

  const callByStay = new Map(calls.map((c) => [c.pensionStayId, c]));
  const label = (s: { tractorEconomic: string | null; trailerEconomic: string | null }) => s.tractorEconomic ?? `Remolque ${s.trailerEconomic ?? ""}`;
  const pension: ShippingPensionRow[] = stays
    .map((s) => {
      const c = callByStay.get(s.id);
      return {
        id: s.id,
        kind: s.kind,
        tractorEconomic: s.tractorEconomic,
        tractorPlate: s.tractorPlate,
        trailerEconomic: s.trailerEconomic,
        containerNumber: s.containerNumber,
        carrier: s.carrierSnapshot,
        movement: s.movementType.name,
        operation: s.operationType.name,
        shipmentCode: s.shipmentCode,
        customerRef: s.customerRef,
        loaded: s.loaded,
        minutes: mins(s.arrivedAt),
        call: c ? { id: c.id, status: c.status, priority: c.priority, dockId: c.dockId, dock: c.dock.name, note: c.note, requestedAt: c.requestedAt, minutes: mins(c.requestedAt) } : null,
      };
    })
    .sort((a, b) => Number(b.call?.priority === "URGENT") - Number(a.call?.priority === "URGENT") || Number(!!b.call) - Number(!!a.call) || b.minutes - a.minutes);

  const plant: ShippingPlantRow[] = cargo.map((c) => ({
    id: c.id,
    tractorEconomic: c.tractorEconomic,
    trailerEconomic: c.entryTrailerEconomic,
    carrier: c.carrierSnapshot,
    movement: c.movementType.name,
    shipmentCode: c.shipmentCode,
    dock: c.dockReleasedAt ? null : (c.dock?.name ?? null),
    status: c.status,
    minutesInside: mins(c.entryAt),
    minutesAtDock: c.dockArrivalAt && !c.dockReleasedAt ? mins(c.dockArrivalAt) : null,
    fromPension: !!c.dockCall,
  }));

  const occupied = new Map(cargo.filter((c) => c.dockId && !c.dockReleasedAt).map((c) => [c.dockId!, c.tractorEconomic ?? c.entryTrailerEconomic ?? "Unidad"]));
  const dockList: ShippingDock[] = docks.map((d) => {
    const dc = calls.filter((c) => c.dockId === d.id).map((c) => `${label(c.pensionStay)}${c.status === "EN_ROUTE" ? " (en camino)" : ""}`);
    const occ = occupied.get(d.id) ?? null;
    return { id: d.id, name: d.name, state: occ ? "occupied" : dc.length ? "called" : "free", occupant: occ, calls: dc };
  });

  return { pension, plant, docks: dockList };
}
export type ShippingBoard = Awaited<ReturnType<typeof shippingBoard>>;
