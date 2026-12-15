import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ACCESS_STATUS, ALERT_SEVERITY, ALERT_STATUS, ALERT_TYPE, PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import type { AnalyticsFilter, DetailView } from "./filters";
import { from, n, where, type Kind } from "./sql";

export const DETAIL_PAGE_SIZE = 50;
export const EXPORT_MAX_ROWS = 20_000;

const KIND: Record<DetailView, Kind> = { personas: "person", vehiculos: "vehicle", carga: "cargo", alertas: "alert" };
export const VIEW_LABEL: Record<DetailView, string> = { personas: "Personas", vehiculos: "Vehículos ligeros", carga: "Transporte de carga", alertas: "Alertas" };

export interface DetailColumn {
  key: string;
  label: string;
  width?: number; // ancho relativo en PDF/Excel
}

export interface DetailRow {
  id: string;
  href: string;
  cells: Record<string, string>;
}

export const COLUMNS: Record<DetailView, DetailColumn[]> = {
  personas: [
    { key: "entry", label: "Entrada", width: 16 },
    { key: "name", label: "Nombre", width: 26 },
    { key: "type", label: "Tipo", width: 12 },
    { key: "company", label: "Empresa", width: 24 },
    { key: "site", label: "Sitio / caseta", width: 22 },
    { key: "exit", label: "Salida", width: 16 },
    { key: "stay", label: "Permanencia", width: 12 },
    { key: "status", label: "Estatus", width: 12 },
  ],
  vehiculos: [
    { key: "entry", label: "Entrada", width: 16 },
    { key: "plate", label: "Placas", width: 12 },
    { key: "category", label: "Categoría", width: 16 },
    { key: "vehicle", label: "Vehículo", width: 20 },
    { key: "driver", label: "Conductor", width: 24 },
    { key: "site", label: "Sitio / caseta", width: 22 },
    { key: "exit", label: "Salida", width: 16 },
    { key: "status", label: "Estatus", width: 12 },
  ],
  carga: [
    { key: "entry", label: "Entrada", width: 16 },
    { key: "unit", label: "Tracto / remolque", width: 22 },
    { key: "carrier", label: "Transportista", width: 24 },
    { key: "movement", label: "Movimiento", width: 14 },
    { key: "operation", label: "Operación", width: 14 },
    { key: "shipment", label: "Embarque", width: 16 },
    { key: "site", label: "Sitio / caseta", width: 22 },
    { key: "exit", label: "Salida", width: 16 },
    { key: "status", label: "Estatus", width: 12 },
  ],
  alertas: [
    { key: "created", label: "Fecha", width: 16 },
    { key: "severity", label: "Severidad", width: 10 },
    { key: "type", label: "Tipo", width: 18 },
    { key: "title", label: "Descripción", width: 40 },
    { key: "site", label: "Sitio", width: 14 },
    { key: "status", label: "Estatus", width: 12 },
    { key: "attended", label: "Atendió", width: 20 },
  ],
};

/** IDs (paginados) que cumplen el filtro, en orden cronológico descendente. */
async function ids(view: DetailView, siteIds: string[], f: AnalyticsFilter, limit: number, offset: number) {
  const kind = KIND[view];
  const a = kind === "person" ? "r" : kind === "vehicle" ? "v" : kind === "cargo" ? "c" : "a";
  const time = kind === "alert" ? "createdAt" : "entryAt";
  const w = where(kind, f, siteIds);
  const [count, rows] = await Promise.all([
    prisma.$queryRaw<{ n: bigint }[]>(Prisma.sql`SELECT COUNT(*) AS n FROM ${from(kind)} WHERE ${w}`),
    prisma.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT ${Prisma.raw(`${a}.id`)} FROM ${from(kind)} WHERE ${w} ORDER BY ${Prisma.raw(`${a}."${time}"`)} DESC LIMIT ${limit} OFFSET ${offset}`,
    ),
  ]);
  return { total: n(count[0]?.n), ids: rows.map((r) => r.id) };
}

const dt = (d: Date | null | undefined, tz: string) => (d ? formatSiteDateTime(d, tz) : "");
const order = <T extends { id: string }>(list: T[], idList: string[]) => {
  const m = new Map(list.map((x) => [x.id, x]));
  return idList.map((i) => m.get(i)).filter((x): x is T => !!x);
};

export async function detailRows(view: DetailView, siteIds: string[], f: AnalyticsFilter, opts: { page?: number; all?: boolean } = {}) {
  const limit = opts.all ? EXPORT_MAX_ROWS : DETAIL_PAGE_SIZE;
  const offset = opts.all ? 0 : ((opts.page ?? 1) - 1) * DETAIL_PAGE_SIZE;
  const { total, ids: list } = await ids(view, siteIds, f, limit, offset);
  let rows: DetailRow[] = [];

  if (view === "personas") {
    const recs = await prisma.accessRecord.findMany({ where: { id: { in: list } }, include: { site: true, entryCheckpoint: true } });
    rows = order(recs, list).map((r) => ({
      id: r.id,
      href: `/registros/${r.id}`,
      cells: {
        entry: dt(r.entryAt, r.site.timezone),
        name: r.fullNameSnapshot,
        type: PERSON_TYPE[r.personType] ?? r.personType,
        company: r.companySnapshot ?? "",
        site: `${r.site.name} · ${r.entryCheckpoint.name}`,
        exit: dt(r.exitAt, r.site.timezone),
        stay: r.exitAt ? formatDuration(r.exitAt.getTime() - r.entryAt.getTime()) : "",
        status: ACCESS_STATUS[r.status] ?? r.status,
      },
    }));
  } else if (view === "vehiculos") {
    const recs = await prisma.vehicleAccess.findMany({ where: { id: { in: list } }, include: { site: true, entryCheckpoint: true } });
    rows = order(recs, list).map((v) => ({
      id: v.id,
      href: `/registros/vehiculos/${v.id}`,
      cells: {
        entry: dt(v.entryAt, v.site.timezone),
        plate: v.plate,
        category: VEHICLE_CATEGORY[v.category] ?? v.category,
        vehicle: [v.make, v.model, v.color].filter(Boolean).join(" "),
        driver: v.driverName,
        site: `${v.site.name} · ${v.entryCheckpoint.name}`,
        exit: dt(v.exitAt, v.site.timezone),
        status: ACCESS_STATUS[v.status] ?? v.status,
      },
    }));
  } else if (view === "carga") {
    const recs = await prisma.cargoAccess.findMany({
      where: { id: { in: list } },
      include: { site: true, entryCheckpoint: true, movementType: true, operationType: true, carrierCompany: { select: { legalName: true } } },
    });
    rows = order(recs, list).map((c) => ({
      id: c.id,
      href: `/registros/carga/${c.id}`,
      cells: {
        entry: dt(c.entryAt, c.site.timezone),
        unit: [c.tractorEconomic ?? c.tractorPlate, c.entryTrailerEconomic ?? c.entryTrailerPlate].filter(Boolean).join(" / "),
        carrier: c.carrierCompany?.legalName ?? c.carrierSnapshot,
        movement: c.movementType.name,
        operation: c.operationType.name,
        shipment: c.shipmentCode ?? "",
        site: `${c.site.name} · ${c.entryCheckpoint.name}`,
        exit: dt(c.exitAt, c.site.timezone),
        status: ACCESS_STATUS[c.status] ?? c.status,
      },
    }));
  } else {
    const recs = await prisma.alert.findMany({
      where: { id: { in: list } },
      include: { site: true, acknowledgedBy: { select: { name: true } }, resolvedBy: { select: { name: true } } },
    });
    rows = order(recs, list).map((a) => ({
      id: a.id,
      href: `/alertas/${a.id}`,
      cells: {
        created: dt(a.createdAt, a.site.timezone),
        severity: ALERT_SEVERITY[a.severity] ?? a.severity,
        type: ALERT_TYPE[a.type] ?? a.type,
        title: a.title,
        site: a.site.name,
        status: ALERT_STATUS[a.status] ?? a.status,
        attended: a.resolvedBy?.name ?? a.acknowledgedBy?.name ?? "",
      },
    }));
  }
  return { total, rows, columns: COLUMNS[view] };
}
