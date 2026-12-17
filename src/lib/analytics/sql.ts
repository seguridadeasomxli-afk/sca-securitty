import "server-only";
import { Prisma } from "@prisma/client";
import { addDays, type AnalyticsFilter } from "./filters";

/**
 * Constructor de condiciones SQL para analítica. Todas las fechas se evalúan en la
 * zona horaria de cada sitio (`AT TIME ZONE s.timezone`), por eso cada consulta une
 * la tabla con `sites s`. Un filtro que no aplica a un conjunto se ignora (D-043).
 */
export type Kind = "person" | "vehicle" | "cargo" | "alert" | "yard";

interface Cols {
  alias: string;
  time: string;
  cp?: string;
  user?: string;
  soft: boolean; // tiene deletedAt
}

const DEFAULTS: Record<Kind, Cols> = {
  person: { alias: "r", time: "entryAt", cp: "entryCheckpointId", user: "entryUserId", soft: true },
  vehicle: { alias: "v", time: "entryAt", cp: "entryCheckpointId", user: "entryUserId", soft: true },
  cargo: { alias: "c", time: "entryAt", cp: "entryCheckpointId", user: "entryUserId", soft: true },
  alert: { alias: "a", time: "createdAt", cp: "checkpointId", soft: false },
  yard: { alias: "y", time: "arrivedAt", soft: false },
};

export const TABLE: Record<Kind, string> = {
  person: "access_records",
  vehicle: "vehicle_access",
  cargo: "cargo_access",
  alert: "alerts",
  yard: "yard_stays",
};

const q = (alias: string, col: string) => Prisma.raw(`${alias}."${col}"`);
/** Hora local (timestamp sin zona) de una columna. */
export const local = (alias: string, col: string) => Prisma.raw(`(${alias}."${col}" AT TIME ZONE s.timezone)`);

/** FROM <tabla> <alias> JOIN sites s */
export function from(kind: Kind): Prisma.Sql {
  const a = DEFAULTS[kind].alias;
  return Prisma.raw(`${TABLE[kind]} ${a} JOIN sites s ON s.id = ${a}."siteId"`);
}

/** Condición «la hora local cae en el turno `sh`» (soporta turnos que cruzan medianoche). */
export function inShiftSql(t: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(CASE WHEN sh."startTime" < sh."endTime" THEN ${t} >= sh."startTime" AND ${t} < sh."endTime"
    WHEN sh."startTime" = sh."endTime" THEN TRUE
    ELSE ${t} >= sh."startTime" OR ${t} < sh."endTime" END)`;
}

export interface CondOptions {
  time?: string;
  cp?: string;
  user?: string;
  /** Ignora estos filtros (p. ej. la tendencia de salidas no filtra por permanencia). */
  skip?: (keyof AnalyticsFilter)[];
}

/** WHERE completo para un conjunto con el filtro dado. */
export function where(kind: Kind, f: AnalyticsFilter, siteIds: string[], opts: CondOptions = {}): Prisma.Sql {
  const d = DEFAULTS[kind];
  const a = d.alias;
  const time = opts.time ?? d.time;
  const cp = opts.cp ?? d.cp;
  const user = opts.user ?? d.user;
  const has = (k: keyof AnalyticsFilter) => f[k] !== undefined && !opts.skip?.includes(k);
  const lt = local(a, time);
  const c: Prisma.Sql[] = [];
  if (siteIds.length === 0) c.push(Prisma.sql`FALSE`);
  else c.push(Prisma.sql`${q(a, "siteId")} IN (${Prisma.join(siteIds)})`);
  if (d.soft) c.push(Prisma.sql`${q(a, "deletedAt")} IS NULL`);
  // Cota UTC holgada (usa índices) + día local exacto
  c.push(Prisma.sql`${q(a, time)} >= ${addDays(f.desde, -1)}::date AND ${q(a, time)} < ${addDays(f.hasta, 2)}::date`);
  c.push(Prisma.sql`${lt}::date BETWEEN ${f.desde}::date AND ${f.hasta}::date`);
  if (has("caseta") && cp) c.push(Prisma.sql`${q(a, cp)} = ${f.caseta}`);
  if (has("turno"))
    c.push(
      Prisma.sql`EXISTS (SELECT 1 FROM shifts sh WHERE sh."siteId" = ${q(a, "siteId")} AND sh.name = ${f.turno} AND ${inShiftSql(Prisma.sql`to_char(${lt}, 'HH24:MI')`)})`,
    );
  if (has("hora")) c.push(Prisma.sql`EXTRACT(HOUR FROM ${lt}) = ${f.hora}`);
  if (has("dia")) c.push(Prisma.sql`EXTRACT(DOW FROM ${lt}) = ${f.dia}`);
  if (has("guardia") && user) c.push(Prisma.sql`${q(a, user)} = ${f.guardia}`);
  if (has("estatus") && kind !== "alert" && kind !== "yard") c.push(Prisma.sql`${q(a, "status")}::text = ${f.estatus}`);

  if (kind === "person") {
    if (has("tipo")) c.push(Prisma.sql`r."personType"::text = ${f.tipo}`);
    if (has("empresa")) c.push(Prisma.sql`r."companyId" = ${f.empresa}`);
    if (has("estMin") || has("estMax")) c.push(Prisma.sql`r."exitAt" IS NOT NULL`);
    if (has("estMin")) c.push(Prisma.sql`r."exitAt" - r."entryAt" >= make_interval(mins => ${f.estMin}::int)`);
    if (has("estMax")) c.push(Prisma.sql`r."exitAt" - r."entryAt" < make_interval(mins => ${f.estMax! + 1}::int)`);
    if (has("gafete")) c.push(Prisma.sql`r."badgeReturned" = FALSE`);
  }
  if (kind === "vehicle" && has("vehiculo")) c.push(Prisma.sql`v.category::text = ${f.vehiculo}`);
  if (kind === "cargo") {
    if (has("empresa")) c.push(Prisma.sql`c."carrierCompanyId" = ${f.empresa}`);
    if (has("operacion")) c.push(Prisma.sql`c."operationTypeId" = ${f.operacion}`);
    if (has("mov")) c.push(Prisma.sql`c."movementTypeId" IN (SELECT id FROM movement_types WHERE code = ${f.mov} OR behavior = ${f.mov})`);
    if (has("insp")) c.push(Prisma.sql`c.status <> 'DENIED' AND NOT EXISTS (SELECT 1 FROM inspections i WHERE i."cargoAccessId" = c.id AND i.phase = 'ENTRY')`);
  }
  if (kind === "alert") {
    if (has("alerta")) c.push(Prisma.sql`a.type::text = ${f.alerta}`);
    if (f.atendida === "si") c.push(Prisma.sql`(a."acknowledgedAt" IS NOT NULL OR a."resolvedAt" IS NOT NULL)`);
    if (f.atendida === "no") c.push(Prisma.sql`a."acknowledgedAt" IS NULL AND a."resolvedAt" IS NULL`);
  }
  if (kind === "yard" && has("operacion")) c.push(Prisma.sql`y."operationTypeId" = ${f.operacion}`);
  return Prisma.join(c, " AND ");
}

export const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
