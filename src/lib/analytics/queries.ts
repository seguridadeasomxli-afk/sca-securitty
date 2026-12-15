import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { STAY_BUCKETS, type AnalyticsFilter } from "./filters";
import { from, inShiftSql, local, n, where } from "./sql";

export interface Kpis {
  accesses: number;
  uniquePersons: number;
  visitors: number;
  contractors: number;
  suppliers: number;
  cargoUnits: number;
  lightVehicles: number;
  avgStayMin: number | null;
  avgYardMin: number | null;
  alerts: number;
  alertsAttended: number;
  badgesNotReturned: number;
  sealDiscrepancies: number;
  rejections: number;
}

export interface DashboardData {
  kpis: Kpis;
  trend: { period: string; entries: number; exits: number; cargo: number; vehicles: number }[];
  heatmap: { dow: number; hour: number; count: number }[];
  bySite: { id: string; name: string; persons: number; vehicles: number; cargo: number }[];
  byCheckpoint: { id: string; name: string; site: string; persons: number; vehicles: number; cargo: number }[];
  topCompaniesVolume: { id: string; name: string; count: number }[];
  topCompaniesStay: { id: string; name: string; avgMin: number; count: number }[];
  cargoByOperation: { id: string; name: string; count: number }[];
  cargoByMovement: { code: string; name: string; count: number }[];
  cargoByCarrier: { id: string | null; name: string; count: number }[];
  cycle: { toDockMin: number | null; atDockMin: number | null; toExitMin: number | null; totalMin: number | null; units: number };
  stayHistogram: { label: string; min: number; max?: number; count: number }[];
  overstay: { count: number; high: number };
  productivityCheckpoint: { id: string; name: string; site: string; count: number }[];
  productivityGuard: { id: string; name: string; count: number; shifts: number; perShift: number }[];
  compliance: { cargoEntered: number; entryInspections: number; loadedExits: number; exitInspections: number; docsExpiring: number; docsExpired: number };
  docs: { id: string; owner: string; type: string; expiresAt: string; expired: boolean }[];
}

type Row = Record<string, unknown>;
const raw = <T = Row>(sql: Prisma.Sql) => prisma.$queryRaw<T[]>(sql);
const mins = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v)));

export async function dashboard(siteIds: string[], f: AnalyticsFilter): Promise<DashboardData> {
  const P = where("person", f, siteIds);
  const V = where("vehicle", f, siteIds);
  const C = where("cargo", f, siteIds);
  const A = where("alert", f, siteIds);
  const Y = where("yard", f, siteIds);
  const trunc = Prisma.raw(`'${f.gran}'`);
  const periodOf = (alias: string, col: string) => Prisma.sql`date_trunc(${trunc}, ${local(alias, col)})::date`;

  const [
    kp,
    kv,
    kc,
    ka,
    ky,
    trendIn,
    trendOut,
    trendCargo,
    trendVeh,
    heat,
    siteP,
    siteV,
    siteC,
    cpRows,
    topVol,
    topStay,
    byOp,
    byMov,
    byCarrier,
    cycle,
    hist,
    over,
    prodCp,
    prodGuard,
    comp,
    docs,
  ] = await Promise.all([
    raw(Prisma.sql`SELECT
        COUNT(*) FILTER (WHERE r.status <> 'DENIED') AS accesses,
        COUNT(DISTINCT COALESCE(r."employeeId", r."personId", r."fullNameSnapshot")) FILTER (WHERE r.status <> 'DENIED') AS unique_persons,
        COUNT(*) FILTER (WHERE r.status <> 'DENIED' AND r."personType" = 'VISITOR') AS visitors,
        COUNT(*) FILTER (WHERE r.status <> 'DENIED' AND r."personType" = 'CONTRACTOR') AS contractors,
        COUNT(*) FILTER (WHERE r.status <> 'DENIED' AND r."personType" = 'SUPPLIER') AS suppliers,
        AVG(EXTRACT(EPOCH FROM r."exitAt" - r."entryAt") / 60) FILTER (WHERE r."exitAt" IS NOT NULL) AS avg_stay,
        COUNT(*) FILTER (WHERE r."badgeReturned" = FALSE) AS badges,
        COUNT(*) FILTER (WHERE r.status = 'DENIED') AS denied
      FROM ${from("person")} WHERE ${P}`),
    raw(Prisma.sql`SELECT COUNT(*) FILTER (WHERE v.status <> 'DENIED') AS n, COUNT(*) FILTER (WHERE v.status = 'DENIED') AS denied FROM ${from("vehicle")} WHERE ${V}`),
    raw(Prisma.sql`SELECT COUNT(*) FILTER (WHERE c.status <> 'DENIED') AS n, COUNT(*) FILTER (WHERE c.status = 'DENIED') AS denied FROM ${from("cargo")} WHERE ${C}`),
    raw(Prisma.sql`SELECT COUNT(*) AS n,
        COUNT(*) FILTER (WHERE a."acknowledgedAt" IS NOT NULL OR a."resolvedAt" IS NOT NULL) AS attended,
        COUNT(*) FILTER (WHERE a.type = 'SEAL_MISMATCH') AS seals
      FROM ${from("alert")} WHERE ${A}`),
    raw(Prisma.sql`SELECT AVG(EXTRACT(EPOCH FROM y."departedAt" - y."arrivedAt") / 60) FILTER (WHERE y."departedAt" IS NOT NULL) AS avg FROM ${from("yard")} WHERE ${Y}`),
    raw(Prisma.sql`SELECT ${periodOf("r", "entryAt")} AS p, COUNT(*) AS n FROM ${from("person")} WHERE ${P} AND r.status <> 'DENIED' GROUP BY 1`),
    raw(
      Prisma.sql`SELECT ${periodOf("r", "exitAt")} AS p, COUNT(*) AS n FROM ${from("person")} WHERE r."exitAt" IS NOT NULL AND ${where("person", f, siteIds, {
        time: "exitAt",
        cp: "exitCheckpointId",
        user: "exitUserId",
        skip: ["estatus"],
      })} GROUP BY 1`,
    ),
    raw(Prisma.sql`SELECT ${periodOf("c", "entryAt")} AS p, COUNT(*) AS n FROM ${from("cargo")} WHERE ${C} AND c.status <> 'DENIED' GROUP BY 1`),
    raw(Prisma.sql`SELECT ${periodOf("v", "entryAt")} AS p, COUNT(*) AS n FROM ${from("vehicle")} WHERE ${V} AND v.status <> 'DENIED' GROUP BY 1`),
    raw(
      Prisma.sql`SELECT EXTRACT(DOW FROM ${local("r", "entryAt")})::int AS dow, EXTRACT(HOUR FROM ${local("r", "entryAt")})::int AS hour, COUNT(*) AS n
        FROM ${from("person")} WHERE ${P} AND r.status <> 'DENIED' GROUP BY 1, 2`,
    ),
    raw(Prisma.sql`SELECT s.id, s.name, COUNT(*) AS n FROM ${from("person")} WHERE ${P} AND r.status <> 'DENIED' GROUP BY s.id, s.name`),
    raw(Prisma.sql`SELECT s.id, COUNT(*) AS n FROM ${from("vehicle")} WHERE ${V} AND v.status <> 'DENIED' GROUP BY s.id`),
    raw(Prisma.sql`SELECT s.id, COUNT(*) AS n FROM ${from("cargo")} WHERE ${C} AND c.status <> 'DENIED' GROUP BY s.id`),
    raw(Prisma.sql`SELECT k.id, k.name, s2.name AS site, x.kind, x.n FROM (
          SELECT r."entryCheckpointId" AS cp, 'p' AS kind, COUNT(*) AS n FROM ${from("person")} WHERE ${P} AND r.status <> 'DENIED' GROUP BY 1
          UNION ALL SELECT v."entryCheckpointId", 'v', COUNT(*) FROM ${from("vehicle")} WHERE ${V} AND v.status <> 'DENIED' GROUP BY 1
          UNION ALL SELECT c."entryCheckpointId", 'c', COUNT(*) FROM ${from("cargo")} WHERE ${C} AND c.status <> 'DENIED' GROUP BY 1
        ) x JOIN checkpoints k ON k.id = x.cp JOIN sites s2 ON s2.id = k."siteId"`),
    raw(Prisma.sql`SELECT r."companyId" AS id, co."legalName" AS name, COUNT(*) AS n
        FROM ${from("person")} JOIN companies co ON co.id = r."companyId"
        WHERE ${P} AND r.status <> 'DENIED' GROUP BY 1, 2 ORDER BY n DESC LIMIT 10`),
    raw(Prisma.sql`SELECT r."companyId" AS id, co."legalName" AS name, AVG(EXTRACT(EPOCH FROM r."exitAt" - r."entryAt") / 60) AS avg, COUNT(*) AS n
        FROM ${from("person")} JOIN companies co ON co.id = r."companyId"
        WHERE ${P} AND r."exitAt" IS NOT NULL GROUP BY 1, 2 HAVING COUNT(*) >= 5 ORDER BY avg DESC LIMIT 10`),
    raw(Prisma.sql`SELECT o.id, o.name, COUNT(*) AS n FROM ${from("cargo")} JOIN operation_types o ON o.id = c."operationTypeId"
        WHERE ${C} AND c.status <> 'DENIED' GROUP BY 1, 2 ORDER BY n DESC`),
    raw(Prisma.sql`SELECT m.code, m.name, COUNT(*) AS n FROM ${from("cargo")} JOIN movement_types m ON m.id = c."movementTypeId"
        WHERE ${C} AND c.status <> 'DENIED' GROUP BY 1, 2 ORDER BY n DESC`),
    raw(Prisma.sql`SELECT c."carrierCompanyId" AS id, COALESCE(co."legalName", c."carrierSnapshot") AS name, COUNT(*) AS n
        FROM ${from("cargo")} LEFT JOIN companies co ON co.id = c."carrierCompanyId"
        WHERE ${C} AND c.status <> 'DENIED' GROUP BY 1, 2 ORDER BY n DESC LIMIT 10`),
    raw(Prisma.sql`SELECT
        AVG(EXTRACT(EPOCH FROM c."dockArrivalAt" - c."entryAt") / 60) AS to_dock,
        AVG(EXTRACT(EPOCH FROM c."dockReleasedAt" - c."dockArrivalAt") / 60) AS at_dock,
        AVG(EXTRACT(EPOCH FROM c."exitAt" - c."dockReleasedAt") / 60) AS to_exit,
        AVG(EXTRACT(EPOCH FROM c."exitAt" - c."entryAt") / 60) AS total,
        COUNT(*) AS n
      FROM ${from("cargo")} WHERE ${C} AND c."exitAt" IS NOT NULL AND c."dockArrivalAt" IS NOT NULL AND c."dockReleasedAt" IS NOT NULL`),
    raw(Prisma.sql`SELECT FLOOR(EXTRACT(EPOCH FROM r."exitAt" - r."entryAt") / 60)::int AS m FROM ${from("person")} WHERE ${P} AND r."exitAt" IS NOT NULL`).then(
      (rows) => rows.map((x) => n(x.m)),
    ),
    raw(Prisma.sql`SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE a.severity IN ('HIGH', 'CRITICAL')) AS high FROM ${from("alert")} WHERE ${A} AND a.type = 'OVERSTAY'`),
    raw(Prisma.sql`SELECT k.id, k.name, s2.name AS site, SUM(x.n) AS n FROM (SELECT ev.cp, COUNT(*) AS n FROM (${eventsRows(f, siteIds)}) ev GROUP BY ev.cp) x
        JOIN checkpoints k ON k.id = x.cp JOIN sites s2 ON s2.id = k."siteId" GROUP BY 1, 2, 3 ORDER BY n DESC`),
    raw(Prisma.sql`WITH ev AS (${eventsRows(f, siteIds)})
        SELECT u.id, u.name, COUNT(*) AS n,
          COUNT(DISTINCT sh.id || ':' || ((ev.at AT TIME ZONE s.timezone) - CASE WHEN sh."startTime" > sh."endTime"
            AND to_char(ev.at AT TIME ZONE s.timezone, 'HH24:MI') < sh."endTime" THEN INTERVAL '1 day' ELSE INTERVAL '0' END)::date) AS shifts
        FROM ev JOIN sites s ON s.id = ev.site JOIN users u ON u.id = ev.uid
        LEFT JOIN shifts sh ON sh."siteId" = ev.site AND sh.active AND ${inShiftSql(Prisma.sql`to_char(ev.at AT TIME ZONE s.timezone, 'HH24:MI')`)}
        GROUP BY 1, 2 ORDER BY n DESC LIMIT 15`),
    raw(Prisma.sql`SELECT
        COUNT(*) FILTER (WHERE c.status <> 'DENIED') AS entered,
        COUNT(*) FILTER (WHERE c.status <> 'DENIED' AND EXISTS (SELECT 1 FROM inspections i WHERE i."cargoAccessId" = c.id AND i.phase = 'ENTRY')) AS entry_insp,
        COUNT(*) FILTER (WHERE c."loadedOnExit" = TRUE AND c."exitAt" IS NOT NULL) AS loaded_exits,
        COUNT(*) FILTER (WHERE c."loadedOnExit" = TRUE AND c."exitAt" IS NOT NULL AND EXISTS (SELECT 1 FROM inspections i WHERE i."cargoAccessId" = c.id AND i.phase = 'EXIT')) AS exit_insp
      FROM ${from("cargo")} WHERE ${C}`),
    docsExpiring(siteIds),
  ]);

  const p = kp[0] ?? {};
  // Tendencia: unión de periodos
  const trendMap = new Map<string, { period: string; entries: number; exits: number; cargo: number; vehicles: number }>();
  const put = (rows: Row[], key: "entries" | "exits" | "cargo" | "vehicles") => {
    for (const r of rows) {
      const period = (r.p as Date).toISOString().slice(0, 10);
      const e = trendMap.get(period) ?? { period, entries: 0, exits: 0, cargo: 0, vehicles: 0 };
      e[key] = n(r.n);
      trendMap.set(period, e);
    }
  };
  put(trendIn, "entries");
  put(trendOut, "exits");
  put(trendCargo, "cargo");
  put(trendVeh, "vehicles");

  const siteMap = new Map<string, { id: string; name: string; persons: number; vehicles: number; cargo: number }>();
  const sites = await prisma.site.findMany({ where: { id: { in: siteIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  for (const s of sites) siteMap.set(s.id, { id: s.id, name: s.name, persons: 0, vehicles: 0, cargo: 0 });
  for (const r of siteP) siteMap.get(r.id as string)!.persons = n(r.n);
  for (const r of siteV) siteMap.get(r.id as string)!.vehicles = n(r.n);
  for (const r of siteC) siteMap.get(r.id as string)!.cargo = n(r.n);

  const cpMap = new Map<string, { id: string; name: string; site: string; persons: number; vehicles: number; cargo: number }>();
  for (const r of cpRows) {
    const e = cpMap.get(r.id as string) ?? { id: r.id as string, name: r.name as string, site: r.site as string, persons: 0, vehicles: 0, cargo: 0 };
    e[r.kind === "p" ? "persons" : r.kind === "v" ? "vehicles" : "cargo"] = n(r.n);
    cpMap.set(e.id, e);
  }

  const c0 = comp[0] ?? {};
  const cy = cycle[0] ?? {};
  return {
    kpis: {
      accesses: n(p.accesses),
      uniquePersons: n(p.unique_persons),
      visitors: n(p.visitors),
      contractors: n(p.contractors),
      suppliers: n(p.suppliers),
      cargoUnits: n(kc[0]?.n),
      lightVehicles: n(kv[0]?.n),
      avgStayMin: mins(p.avg_stay),
      avgYardMin: mins(ky[0]?.avg),
      alerts: n(ka[0]?.n),
      alertsAttended: n(ka[0]?.attended),
      badgesNotReturned: n(p.badges),
      sealDiscrepancies: n(ka[0]?.seals),
      rejections: n(p.denied) + n(kv[0]?.denied) + n(kc[0]?.denied),
    },
    trend: [...trendMap.values()].sort((a, b) => a.period.localeCompare(b.period)),
    heatmap: heat.map((r) => ({ dow: n(r.dow), hour: n(r.hour), count: n(r.n) })),
    bySite: [...siteMap.values()],
    byCheckpoint: [...cpMap.values()].sort((a, b) => b.persons + b.vehicles + b.cargo - (a.persons + a.vehicles + a.cargo)),
    topCompaniesVolume: topVol.map((r) => ({ id: r.id as string, name: r.name as string, count: n(r.n) })),
    topCompaniesStay: topStay.map((r) => ({ id: r.id as string, name: r.name as string, avgMin: Math.round(n(r.avg)), count: n(r.n) })),
    cargoByOperation: byOp.map((r) => ({ id: r.id as string, name: r.name as string, count: n(r.n) })),
    cargoByMovement: byMov.map((r) => ({ code: r.code as string, name: r.name as string, count: n(r.n) })),
    cargoByCarrier: byCarrier.map((r) => ({ id: (r.id as string | null) ?? null, name: r.name as string, count: n(r.n) })),
    cycle: { toDockMin: mins(cy.to_dock), atDockMin: mins(cy.at_dock), toExitMin: mins(cy.to_exit), totalMin: mins(cy.total), units: n(cy.n) },
    stayHistogram: STAY_BUCKETS.map((b) => ({ ...b, count: hist.filter((m) => m >= b.min && (b.max === undefined || m <= b.max)).length })),
    overstay: { count: n(over[0]?.n), high: n(over[0]?.high) },
    productivityCheckpoint: prodCp.map((r) => ({ id: r.id as string, name: r.name as string, site: r.site as string, count: n(r.n) })),
    productivityGuard: prodGuard.map((r) => {
      const shifts = Math.max(1, n(r.shifts));
      return { id: r.id as string, name: r.name as string, count: n(r.n), shifts, perShift: Math.round((n(r.n) / shifts) * 10) / 10 };
    }),
    compliance: {
      cargoEntered: n(c0.entered),
      entryInspections: n(c0.entry_insp),
      loadedExits: n(c0.loaded_exits),
      exitInspections: n(c0.exit_insp),
      docsExpiring: docs.filter((d) => !d.expired).length,
      docsExpired: docs.filter((d) => d.expired).length,
    },
    docs: docs.slice(0, 25),
  };
}

/** Eventos de caseta (entradas y salidas de personas, vehículos y carga) en el rango. */
function eventsRows(f: AnalyticsFilter, siteIds: string[]): Prisma.Sql {
  const out = { time: "exitAt", cp: "exitCheckpointId", user: "exitUserId", skip: ["estatus", "estMin", "estMax"] as (keyof AnalyticsFilter)[] };
  return Prisma.sql`
    SELECT r."siteId" AS site, r."entryCheckpointId" AS cp, r."entryUserId" AS uid, r."entryAt" AS at FROM ${from("person")} WHERE ${where("person", f, siteIds)}
    UNION ALL SELECT r."siteId", r."exitCheckpointId", r."exitUserId", r."exitAt" FROM ${from("person")} WHERE r."exitAt" IS NOT NULL AND r."exitUserId" IS NOT NULL AND ${where("person", f, siteIds, out)}
    UNION ALL SELECT v."siteId", v."entryCheckpointId", v."entryUserId", v."entryAt" FROM ${from("vehicle")} WHERE ${where("vehicle", f, siteIds)}
    UNION ALL SELECT v."siteId", v."exitCheckpointId", v."exitUserId", v."exitAt" FROM ${from("vehicle")} WHERE v."exitAt" IS NOT NULL AND v."exitUserId" IS NOT NULL AND ${where("vehicle", f, siteIds, out)}
    UNION ALL SELECT c."siteId", c."entryCheckpointId", c."entryUserId", c."entryAt" FROM ${from("cargo")} WHERE ${where("cargo", f, siteIds)}
    UNION ALL SELECT c."siteId", c."exitCheckpointId", c."exitUserId", c."exitAt" FROM ${from("cargo")} WHERE c."exitAt" IS NOT NULL AND c."exitUserId" IS NOT NULL AND ${where("cargo", f, siteIds, out)}`;
}

/** Documentos vencidos o por vencer (30 días) de personas o empresas que han ingresado a los sitios en los últimos 90 días. */
async function docsExpiring(siteIds: string[]) {
  if (!siteIds.length) return [];
  const rows = await raw(Prisma.sql`SELECT d.id, d.type::text AS type, d."expiresAt" AS exp,
      COALESCE(pe."fullName", co."legalName", '—') AS owner
    FROM documents d
    LEFT JOIN persons pe ON pe.id = d."personId"
    LEFT JOIN companies co ON co.id = d."companyId"
    WHERE d."deletedAt" IS NULL AND d."expiresAt" IS NOT NULL AND d."expiresAt" < NOW() + INTERVAL '30 days'
      AND d."expiresAt" > NOW() - INTERVAL '90 days'
      AND EXISTS (SELECT 1 FROM access_records r WHERE r."siteId" IN (${Prisma.join(siteIds)}) AND r."entryAt" > NOW() - INTERVAL '90 days'
        AND ((d."personId" IS NOT NULL AND r."personId" = d."personId") OR (d."companyId" IS NOT NULL AND r."companyId" = d."companyId")))
    ORDER BY d."expiresAt" ASC LIMIT 200`);
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id as string,
    owner: r.owner as string,
    type: r.type as string,
    expiresAt: (r.exp as Date).toISOString(),
    expired: (r.exp as Date).getTime() < now,
  }));
}
