import "server-only";
import { prisma } from "@/lib/db";
import { insideNow } from "@/lib/access/queries";
import { cargoInside, yardInventory } from "@/lib/cargo/queries";
import { vehiclesInside } from "@/lib/vehicles/queries";
import { ALERT_TYPE, PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";

const OPEN = { in: ["OPEN", "EXIT_BLOCKED"] as ("OPEN" | "EXIT_BLOCKED")[] };
const LIGHT = ["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR"] as const;

export interface SiteSummary {
  id: string;
  name: string;
  code: string;
  timezone: string;
  persons: Record<string, number>;
  personsTotal: number;
  vehicles: Record<string, number>;
  tractors: number;
  trailers: number;
  yard: number;
  yardLoaded: number;
  utilitiesOnSite: number;
  utilitiesOut: number;
  blocked: number;
  openAlerts: number;
  criticalAlerts: number;
}

export interface FeedItem {
  id: string;
  at: string;
  kind: "entry" | "exit" | "denied" | "alert";
  category: "persona" | "vehiculo" | "carga" | "utilitario" | "alerta";
  text: string;
  detail: string;
  siteId: string;
  href: string | null;
  severity?: string;
}

export interface AlertItem {
  id: string;
  siteId: string;
  severity: string;
  type: string;
  typeLabel: string;
  title: string;
  status: string;
  createdAt: string;
  acknowledgedBy: string | null;
}

export interface FlowItem {
  checkpointId: string;
  siteId: string;
  name: string;
  entries: number;
  exits: number;
}

/** Vista del monitor: resumen por sitio y, si es un solo sitio, el detalle. */
export async function monitorSnapshot(siteIds: string[]) {
  const sites = await prisma.site.findMany({ where: { id: { in: siteIds }, deletedAt: null }, orderBy: { name: "asc" } });
  const ids = sites.map((s) => s.id);
  const now = new Date();
  const hourAgo = new Date(now.getTime() - 3600_000);

  const [persons, vehicles, tractors, trailersOnUnits, yard, blocked, alertsBySite, utilities, utilitiesOut] = await Promise.all([
    prisma.accessRecord.groupBy({ by: ["siteId", "personType"], where: { siteId: { in: ids }, status: OPEN, deletedAt: null }, _count: { _all: true } }),
    prisma.vehicleAccess.groupBy({ by: ["siteId", "category"], where: { siteId: { in: ids }, status: "OPEN", deletedAt: null }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({ by: ["siteId"], where: { siteId: { in: ids }, status: OPEN, deletedAt: null }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({
      by: ["siteId"],
      where: { siteId: { in: ids }, status: OPEN, deletedAt: null, entryTrailerEconomic: { not: null } },
      _count: { _all: true },
    }),
    prisma.yardStay.groupBy({ by: ["siteId", "loaded"], where: { siteId: { in: ids }, status: "IN_YARD" }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({ by: ["siteId"], where: { siteId: { in: ids }, status: "EXIT_BLOCKED", deletedAt: null }, _count: { _all: true } }),
    prisma.alert.groupBy({ by: ["siteId", "severity"], where: { siteId: { in: ids }, status: { not: "RESOLVED" } }, _count: { _all: true } }),
    prisma.vehicle.findMany({
      where: { deletedAt: null, active: true, category: { in: ["COMPANY_UTILITY", "COMPANY_PICKUP"] } },
      select: { economicNumber: true },
    }),
    prisma.utilityTrip.groupBy({ by: ["siteId"], where: { siteId: { in: ids }, status: "OPEN", deletedAt: null }, _count: { _all: true } }),
  ]);
  const count = <T extends { siteId: string; _count: { _all: number } }>(rows: T[], siteId: string, pred: (r: T) => boolean = () => true) =>
    rows.filter((r) => r.siteId === siteId && pred(r)).reduce((a, r) => a + r._count._all, 0);

  const summaries: SiteSummary[] = sites.map((s) => {
    const p: Record<string, number> = {};
    for (const t of Object.keys(PERSON_TYPE)) p[t] = count(persons, s.id, (r) => r.personType === t);
    const v: Record<string, number> = {};
    for (const c of LIGHT) v[c] = count(vehicles, s.id, (r) => r.category === c);
    const out = count(utilitiesOut, s.id);
    const owned = utilities.filter((u) => (u.economicNumber ?? "").toUpperCase().includes(`-${s.code}-`)).length;
    const y = count(yard, s.id);
    return {
      id: s.id,
      name: s.name,
      code: s.code,
      timezone: s.timezone,
      persons: p,
      personsTotal: Object.values(p).reduce((a, b) => a + b, 0),
      vehicles: v,
      tractors: count(tractors, s.id),
      trailers: count(trailersOnUnits, s.id) + y,
      yard: y,
      yardLoaded: count(yard, s.id, (r) => r.loaded),
      utilitiesOnSite: Math.max(owned - out, 0),
      utilitiesOut: out,
      blocked: count(blocked, s.id),
      openAlerts: count(alertsBySite, s.id),
      criticalAlerts: count(alertsBySite, s.id, (r) => r.severity === "CRITICAL"),
    };
  });

  const [alerts, feed, flow] = await Promise.all([activeAlerts(ids), recentFeed(ids), lastHourFlow(ids, hourAgo)]);

  const single = sites.length === 1 ? sites[0]! : null;
  const detail = single
    ? await Promise.all([insideNow(single.id, { take: 300 }), vehiclesInside(single.id, { take: 200 }), cargoInside(single.id, { take: 200 }), yardInventory(single.id)]).then(
        ([people, cars, cargo, yardRows]) => ({
          people: people.map((r) => ({ ...r, entryAt: r.entryAt.toISOString(), items: [] })),
          vehicles: cars.map((r) => ({ ...r, entryAt: r.entryAt.toISOString() })),
          cargo: cargo.map((r) => ({ ...r, entryAt: r.entryAt.toISOString() })),
          yard: yardRows.map((r) => ({ ...r, arrivedAt: r.arrivedAt.toISOString() })),
        }),
      )
    : null;

  return { generatedAt: now.toISOString(), sites: summaries, alerts, feed, flow, detail };
}
export type MonitorSnapshot = Awaited<ReturnType<typeof monitorSnapshot>>;

async function activeAlerts(siteIds: string[]): Promise<AlertItem[]> {
  const rows = await prisma.alert.findMany({
    where: { siteId: { in: siteIds }, status: { not: "RESOLVED" } },
    include: { acknowledgedBy: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
  const rank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  return rows
    .sort((a, b) => rank[a.severity]! - rank[b.severity]! || Number(a.status !== "OPEN") - Number(b.status !== "OPEN") || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 60)
    .map((a) => ({
      id: a.id,
      siteId: a.siteId,
      severity: a.severity,
      type: a.type,
      typeLabel: ALERT_TYPE[a.type] ?? a.type,
      title: a.title,
      status: a.status,
      createdAt: a.createdAt.toISOString(),
      acknowledgedBy: a.acknowledgedBy?.name ?? null,
    }));
}

/** Últimos movimientos (entradas, salidas, negados y alertas) para el feed en vivo. */
async function recentFeed(siteIds: string[], take = 40): Promise<FeedItem[]> {
  const since = new Date(Date.now() - 24 * 3600_000);
  const recent = { OR: [{ entryAt: { gte: since } }, { exitAt: { gte: since } }] };
  const [people, cars, cargo, trips, alerts] = await Promise.all([
    prisma.accessRecord.findMany({
      where: { siteId: { in: siteIds }, deletedAt: null, ...recent },
      select: { id: true, siteId: true, status: true, entryAt: true, exitAt: true, fullNameSnapshot: true, personType: true, companySnapshot: true, entryCheckpoint: { select: { name: true } }, exitCheckpoint: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    prisma.vehicleAccess.findMany({
      where: { siteId: { in: siteIds }, deletedAt: null, ...recent },
      select: { id: true, siteId: true, status: true, entryAt: true, exitAt: true, plate: true, category: true, driverName: true, entryCheckpoint: { select: { name: true } }, exitCheckpoint: { select: { name: true } } },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    prisma.cargoAccess.findMany({
      where: { siteId: { in: siteIds }, deletedAt: null, ...recent },
      select: {
        id: true,
        siteId: true,
        status: true,
        entryAt: true,
        exitAt: true,
        tractorEconomic: true,
        tractorPlate: true,
        entryTrailerEconomic: true,
        carrierSnapshot: true,
        movementType: { select: { name: true } },
        entryCheckpoint: { select: { name: true } },
        exitCheckpoint: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    prisma.utilityTrip.findMany({
      where: { siteId: { in: siteIds }, deletedAt: null, OR: [{ departedAt: { gte: since } }, { returnedAt: { gte: since } }] },
      select: { id: true, siteId: true, status: true, departedAt: true, returnedAt: true, destination: true, vehicle: { select: { economicNumber: true, plate: true } } },
      orderBy: { updatedAt: "desc" },
      take,
    }),
    prisma.alert.findMany({
      where: { siteId: { in: siteIds }, createdAt: { gte: since } },
      select: { id: true, siteId: true, createdAt: true, title: true, type: true, severity: true },
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const items: FeedItem[] = [];
  const move = (status: string, exitAt: Date | null) => (status === "DENIED" ? "denied" : status === "CLOSED" && exitAt ? "exit" : "entry") as FeedItem["kind"];
  for (const r of people) {
    const kind = move(r.status, r.exitAt);
    items.push({
      id: `p-${r.id}-${kind}`,
      at: (kind === "exit" ? r.exitAt! : r.entryAt).toISOString(),
      kind,
      category: "persona",
      text: r.fullNameSnapshot,
      detail: [PERSON_TYPE[r.personType], r.companySnapshot, kind === "exit" ? r.exitCheckpoint?.name : r.entryCheckpoint.name].filter(Boolean).join(" · "),
      siteId: r.siteId,
      href: `/registros/${r.id}`,
    });
  }
  for (const r of cars) {
    const kind = move(r.status, r.exitAt);
    items.push({
      id: `v-${r.id}-${kind}`,
      at: (kind === "exit" ? r.exitAt! : r.entryAt).toISOString(),
      kind,
      category: "vehiculo",
      text: `Vehículo ${r.plate}`,
      detail: [VEHICLE_CATEGORY[r.category], r.driverName, kind === "exit" ? r.exitCheckpoint?.name : r.entryCheckpoint.name].filter(Boolean).join(" · "),
      siteId: r.siteId,
      href: `/registros/vehiculos/${r.id}`,
    });
  }
  for (const r of cargo) {
    const kind = move(r.status, r.exitAt);
    items.push({
      id: `c-${r.id}-${kind}`,
      at: (kind === "exit" ? r.exitAt! : r.entryAt).toISOString(),
      kind,
      category: "carga",
      text: `Tracto ${r.tractorEconomic ?? r.tractorPlate}${r.entryTrailerEconomic ? ` / ${r.entryTrailerEconomic}` : ""}`,
      detail: [r.carrierSnapshot, r.movementType.name, kind === "exit" ? r.exitCheckpoint?.name : r.entryCheckpoint.name, r.status === "EXIT_BLOCKED" ? "salida bloqueada" : null].filter(Boolean).join(" · "),
      siteId: r.siteId,
      href: `/registros/carga/${r.id}`,
    });
  }
  for (const t of trips) {
    const back = t.status === "CLOSED" && t.returnedAt;
    items.push({
      id: `u-${t.id}-${back ? "in" : "out"}`,
      at: (back ? t.returnedAt! : t.departedAt).toISOString(),
      // Para un utilitario, salir del sitio es una «salida» y regresar una «entrada»
      kind: back ? "entry" : "exit",
      category: "utilitario",
      text: `Utilitario ${t.vehicle.economicNumber ?? t.vehicle.plate}`,
      detail: back ? "Regresó" : `Salió a ${t.destination}`,
      siteId: t.siteId,
      href: "/registros/utilitarios",
    });
  }
  for (const a of alerts) {
    items.push({
      id: `a-${a.id}`,
      at: a.createdAt.toISOString(),
      kind: "alert",
      category: "alerta",
      text: a.title,
      detail: ALERT_TYPE[a.type] ?? a.type,
      siteId: a.siteId,
      href: `/alertas/${a.id}`,
      severity: a.severity,
    });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, take);
}

/** Entradas y salidas de la última hora por caseta (personas, vehículos y carga). */
async function lastHourFlow(siteIds: string[], since: Date): Promise<FlowItem[]> {
  const site = { siteId: { in: siteIds }, deletedAt: null };
  const [checkpoints, pIn, pOut, vIn, vOut, cIn, cOut] = await Promise.all([
    prisma.checkpoint.findMany({ where: { siteId: { in: siteIds }, deletedAt: null, active: true }, orderBy: { name: "asc" } }),
    prisma.accessRecord.groupBy({ by: ["entryCheckpointId"], where: { ...site, entryAt: { gte: since }, status: { not: "DENIED" } }, _count: { _all: true } }),
    prisma.accessRecord.groupBy({ by: ["exitCheckpointId"], where: { ...site, exitAt: { gte: since } }, _count: { _all: true } }),
    prisma.vehicleAccess.groupBy({ by: ["entryCheckpointId"], where: { ...site, entryAt: { gte: since }, status: { not: "DENIED" } }, _count: { _all: true } }),
    prisma.vehicleAccess.groupBy({ by: ["exitCheckpointId"], where: { ...site, exitAt: { gte: since } }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({ by: ["entryCheckpointId"], where: { ...site, entryAt: { gte: since }, status: { not: "DENIED" } }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({ by: ["exitCheckpointId"], where: { ...site, exitAt: { gte: since } }, _count: { _all: true } }),
  ]);
  const sumIn = (id: string) => [pIn, vIn, cIn].flat().filter((r) => r.entryCheckpointId === id).reduce((a, r) => a + r._count._all, 0);
  const sumOut = (id: string) => [pOut, vOut, cOut].flat().filter((r) => r.exitCheckpointId === id).reduce((a, r) => a + r._count._all, 0);
  return checkpoints.map((c) => ({ checkpointId: c.id, siteId: c.siteId, name: c.name, entries: sumIn(c.id), exits: sumOut(c.id) }));
}
