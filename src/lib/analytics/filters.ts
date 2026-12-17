/**
 * Filtros de analítica (puros, compartidos por dashboard, detalle, exportaciones y
 * reportes programados). Las fechas son días locales del sitio (YYYY-MM-DD).
 */

export type Granularity = "day" | "week" | "month";
export type DetailView = "personas" | "vehiculos" | "carga" | "alertas";

export interface AnalyticsFilter {
  sitio?: string;
  caseta?: string;
  desde: string;
  hasta: string;
  turno?: string; // nombre del turno (Matutino, Vespertino, Nocturno)
  tipo?: string; // PersonType
  vehiculo?: string; // VehicleCategory
  empresa?: string; // companyId (empresa de la persona o transportista)
  operacion?: string; // operationTypeId
  gran: Granularity;
  // Parámetros de drill-down
  hora?: number;
  dia?: number; // 0 = domingo
  estMin?: number; // minutos de permanencia
  estMax?: number;
  guardia?: string; // userId que registró
  estatus?: string;
  mov?: string; // código de movimiento
  alerta?: string; // AlertType
  atendida?: "si" | "no";
  insp?: "sin";
  gafete?: "no";
}

export const PERSON_TYPES = ["EMPLOYEE", "VISITOR", "CONTRACTOR", "SUPPLIER", "DRIVER"] as const;
export const VEHICLE_CATEGORIES = ["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR", "COMPANY_UTILITY", "COMPANY_PICKUP", "TRACTOR"] as const;
export const ACCESS_STATUSES = ["OPEN", "CLOSED", "DENIED", "EXIT_BLOCKED"] as const;
export const MOVEMENTS = ["LOAD", "UNLOAD", "EMPTY", "TRAILER_SWAP", "YARD_MOVE"] as const;
export const ALERT_TYPES = [
  "RESTRICTED_MATCH",
  "SEAL_MISMATCH",
  "EXIT_WITHOUT_ENTRY",
  "DUPLICATE_ENTRY",
  "OVERSTAY",
  "BADGE_NOT_RETURNED",
  "EXPIRED_DOCUMENT",
  "INSPECTION_REJECTED",
  "VISITOR_NO_HOST",
  "UTILITY_OVERDUE",
  "OFF_HOURS_ENTRY",
] as const;
export const MAX_RANGE_DAYS = 366;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

function ymdOk(v: unknown): v is string {
  if (typeof v !== "string" || !YMD.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86_400_000);
}

const pick = <T extends readonly string[]>(list: T, v: unknown): T[number] | undefined =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T[number]) : undefined;
const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : undefined);
const int = (v: unknown, min: number, max: number) => {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/**
 * Normaliza parámetros (de la URL o de un reporte guardado). `today` es el día local
 * de referencia; por defecto, los últimos 30 días.
 */
export function parseFilter(sp: Record<string, unknown>, today: string): AnalyticsFilter {
  let hasta = ymdOk(sp.hasta) ? sp.hasta : today;
  let desde = ymdOk(sp.desde) ? sp.desde : addDays(hasta, -29);
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  if (daysBetween(desde, hasta) >= MAX_RANGE_DAYS) desde = addDays(hasta, -(MAX_RANGE_DAYS - 1));
  const span = daysBetween(desde, hasta);
  const gran = pick(["day", "week", "month"] as const, sp.gran) ?? (span > 120 ? "month" : span > 45 ? "week" : "day");
  const estMin = int(sp.estMin, 0, 100_000);
  const estMax = int(sp.estMax, 0, 100_000);
  const turno = typeof sp.turno === "string" && /^[\p{L} ]{1,30}$/u.test(sp.turno) ? sp.turno : undefined;
  return {
    sitio: id(sp.sitio),
    caseta: id(sp.caseta),
    desde,
    hasta,
    turno,
    tipo: pick(PERSON_TYPES, sp.tipo),
    vehiculo: pick(VEHICLE_CATEGORIES, sp.vehiculo),
    empresa: id(sp.empresa),
    operacion: id(sp.operacion),
    gran,
    hora: int(sp.hora, 0, 23),
    dia: int(sp.dia, 0, 6),
    estMin,
    estMax: estMax !== undefined && estMin !== undefined && estMax < estMin ? undefined : estMax,
    guardia: id(sp.guardia),
    estatus: pick(ACCESS_STATUSES, sp.estatus),
    // Código de sistema o de un valor configurado ("se comporta como", C5)
    mov: pick(MOVEMENTS, sp.mov) ?? (typeof sp.mov === "string" && /^[A-Z0-9_]{1,40}$/.test(sp.mov) ? sp.mov : undefined),
    alerta: pick(ALERT_TYPES, sp.alerta),
    atendida: pick(["si", "no"] as const, sp.atendida),
    insp: pick(["sin"] as const, sp.insp),
    gafete: pick(["no"] as const, sp.gafete),
  };
}

/** Parámetros de URL de un filtro (omite vacíos), con cambios opcionales. */
export function filterQuery(f: AnalyticsFilter, patch: Partial<Record<keyof AnalyticsFilter, string | number | undefined>> = {}): string {
  const merged: Record<string, unknown> = { ...f, ...patch };
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== null && v !== "") out.set(k, String(v));
  return out.toString();
}

/** Parámetros de dashboard (sin los de drill-down), para guardar en reportes programados. */
export const BASE_KEYS = ["sitio", "caseta", "turno", "tipo", "vehiculo", "empresa", "operacion"] as const;

/** Rango de un periodo de la tendencia (día, semana ISO que empieza en lunes, o mes). */
export function periodRange(start: string, gran: Granularity): { desde: string; hasta: string } {
  if (gran === "day") return { desde: start, hasta: start };
  if (gran === "week") return { desde: start, hasta: addDays(start, 6) };
  const d = new Date(`${start}T12:00:00Z`);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12));
  return { desde: start, hasta: last.toISOString().slice(0, 10) };
}

/** Cubetas del histograma de permanencia (minutos). */
export const STAY_BUCKETS: { label: string; min: number; max?: number }[] = [
  { label: "< 30 min", min: 0, max: 29 },
  { label: "30–59 min", min: 30, max: 59 },
  { label: "1–2 h", min: 60, max: 119 },
  { label: "2–4 h", min: 120, max: 239 },
  { label: "4–8 h", min: 240, max: 479 },
  { label: "8–12 h", min: 480, max: 719 },
  { label: "12 h o más", min: 720 },
];

/**
 * Rango para una fecha relativa a la ejecución de un reporte programado (zona del sitio):
 * diario = ayer; semanal = lunes a domingo de la semana anterior; mensual = mes anterior.
 */
export function reportPeriod(frequency: "DAILY" | "WEEKLY" | "MONTHLY", todayLocal: string): { desde: string; hasta: string } {
  if (frequency === "DAILY") {
    const y = addDays(todayLocal, -1);
    return { desde: y, hasta: y };
  }
  if (frequency === "WEEKLY") {
    const dow = new Date(`${todayLocal}T12:00:00Z`).getUTCDay(); // 0 domingo
    const thisMonday = addDays(todayLocal, -((dow + 6) % 7));
    return { desde: addDays(thisMonday, -7), hasta: addDays(thisMonday, -1) };
  }
  const d = new Date(`${todayLocal}T12:00:00Z`);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1, 12));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0, 12));
  return { desde: first.toISOString().slice(0, 10), hasta: last.toISOString().slice(0, 10) };
}

/**
 * Siguiente ejecución de un reporte: a las `hour` (hora local del sitio) del siguiente
 * día / lunes / día 1 del mes posterior a `todayLocal` (o el mismo día si aún no llega la hora).
 * Devuelve la fecha local; la conversión a UTC la hace quien llama.
 */
export function nextRunDate(frequency: "DAILY" | "WEEKLY" | "MONTHLY", todayLocal: string, nowMinute: number, hour: number): string {
  const due = nowMinute < hour * 60;
  if (frequency === "DAILY") return due ? todayLocal : addDays(todayLocal, 1);
  if (frequency === "WEEKLY") {
    const dow = new Date(`${todayLocal}T12:00:00Z`).getUTCDay();
    if (dow === 1 && due) return todayLocal;
    return addDays(todayLocal, ((8 - dow) % 7) || 7);
  }
  const d = new Date(`${todayLocal}T12:00:00Z`);
  if (d.getUTCDate() === 1 && due) return todayLocal;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12)).toISOString().slice(0, 10);
}

const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const STATUS_NAMES: Record<string, string> = { OPEN: "Dentro", CLOSED: "Cerrado", DENIED: "Negado", EXIT_BLOCKED: "Salida bloqueada" };
const MOVEMENT_NAMES: Record<string, string> = { LOAD: "Carga", UNLOAD: "Descarga", EMPTY: "Vacío", TRAILER_SWAP: "Cambio de remolque", YARD_MOVE: "Maniobra en patio" };

/** Filtros de drill-down activos, con texto para mostrarlos como chips. */
export function drillChips(f: AnalyticsFilter): { key: keyof AnalyticsFilter; label: string }[] {
  const out: { key: keyof AnalyticsFilter; label: string }[] = [];
  if (f.hora !== undefined) out.push({ key: "hora", label: `Hora ${f.hora}:00–${f.hora}:59` });
  if (f.dia !== undefined) out.push({ key: "dia", label: `Día: ${DAY_NAMES[f.dia]}` });
  if (f.estMin !== undefined) out.push({ key: "estMin", label: `Permanencia ≥ ${fmtMinutes(f.estMin)}` });
  if (f.estMax !== undefined) out.push({ key: "estMax", label: `Permanencia ≤ ${fmtMinutes(f.estMax)}` });
  if (f.guardia) out.push({ key: "guardia", label: "Registrado por un guardia" });
  if (f.estatus) out.push({ key: "estatus", label: `Estatus: ${STATUS_NAMES[f.estatus] ?? f.estatus}` });
  if (f.mov) out.push({ key: "mov", label: `Movimiento: ${MOVEMENT_NAMES[f.mov] ?? f.mov}` });
  if (f.alerta) out.push({ key: "alerta", label: `Tipo de alerta: ${f.alerta}` });
  if (f.atendida) out.push({ key: "atendida", label: f.atendida === "si" ? "Alertas atendidas" : "Alertas sin atender" });
  if (f.insp) out.push({ key: "insp", label: "Sin inspección de entrada" });
  if (f.gafete) out.push({ key: "gafete", label: "Gafete no devuelto" });
  return out;
}

/** "6 h 25 min" a partir de minutos. */
export function fmtMinutes(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 48) return r ? `${h} h ${r} min` : `${h} h`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
