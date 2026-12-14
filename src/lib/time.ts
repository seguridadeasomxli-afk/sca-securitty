import { TZDate } from "@date-fns/tz";

/**
 * Utilidades de zona horaria. Regla del sistema: todo se guarda en UTC y se
 * presenta en la zona horaria del sitio (D-005). Nunca usar la zona del
 * servidor ni del navegador para mostrar horas operativas.
 */

export const DEFAULT_TIMEZONE = "America/Mexico_City";
const LOCALE = "es-MX";

export const SITE_TIMEZONES = [
  { value: "America/Tijuana", label: "Pacífico (Tijuana, Mexicali, Ensenada)" },
  { value: "America/Hermosillo", label: "Sonora (Hermosillo)" },
  { value: "America/Mazatlan", label: "Pacífico (Mazatlán, La Paz)" },
  { value: "America/Chihuahua", label: "Chihuahua" },
  { value: "America/Ciudad_Juarez", label: "Ciudad Juárez" },
  { value: "America/Monterrey", label: "Centro (Monterrey)" },
  { value: "America/Matamoros", label: "Noreste (Matamoros, Reynosa)" },
  { value: "America/Mexico_City", label: "Centro (CDMX, Cuautitlán)" },
  { value: "America/Merida", label: "Centro (Mérida)" },
  { value: "America/Cancun", label: "Sureste (Cancún)" },
] as const;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function fmt(date: Date | string | number, timeZone: string, options: Intl.DateTimeFormatOptions) {
  const d = date instanceof Date ? date : new Date(date);
  return new Intl.DateTimeFormat(LOCALE, { timeZone, ...options }).format(d);
}

/** 14/12/2026, 07:05 */
export function formatSiteDateTime(date: Date | string | number, timeZone: string): string {
  return fmt(date, timeZone, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

export function formatSiteDate(date: Date | string | number, timeZone: string): string {
  return fmt(date, timeZone, { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function formatSiteTime(date: Date | string | number, timeZone: string): string {
  return fmt(date, timeZone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** Abreviatura de la zona (p. ej. "PST", "GMT-6") para etiquetar horas. */
export function timeZoneAbbreviation(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(date);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
}

/**
 * Convierte una fecha y hora "de pared" en la zona del sitio a un instante UTC.
 * localToUtc("2026-03-08", "06:30", "America/Tijuana") → Date UTC.
 */
export function localToUtc(dateYmd: string, timeHm: string, timeZone: string): Date {
  const [y, m, d] = dateYmd.split("-").map(Number);
  const [hh, mm] = timeHm.split(":").map(Number);
  if (!y || !m || !d || hh === undefined || mm === undefined || Number.isNaN(hh) || Number.isNaN(mm)) {
    throw new Error(`Fecha u hora inválida: ${dateYmd} ${timeHm}`);
  }
  return new Date(new TZDate(y, m - 1, d, hh, mm, 0, timeZone).getTime());
}

/** Rango [inicio, fin) en UTC que corresponde al día local `dateYmd` del sitio. */
export function siteDayRangeUtc(dateYmd: string, timeZone: string): { start: Date; end: Date } {
  const start = localToUtc(dateYmd, "00:00", timeZone);
  const [y, m, d] = dateYmd.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const nextYmd = next.toISOString().slice(0, 10);
  const end = localToUtc(nextYmd, "00:00", timeZone);
  return { start, end };
}

/** Fecha local YYYY-MM-DD del instante dado en la zona del sitio. */
export function siteYmd(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return parts; // en-CA → 2026-12-14
}

/** Hora local (0-23) y día de la semana (0=domingo) en la zona del sitio. */
export function siteHourAndWeekday(date: Date, timeZone: string): { hour: number; weekday: number } {
  const tz = new TZDate(date.getTime(), timeZone);
  return { hour: tz.getHours(), weekday: tz.getDay() };
}

/** Minuto del día (0-1439) en la zona del sitio. */
export function siteMinuteOfDay(date: Date, timeZone: string): number {
  const tz = new TZDate(date.getTime(), timeZone);
  return tz.getHours() * 60 + tz.getMinutes();
}

/** "2 h 15 min" */
export function formatDuration(ms: number): string {
  if (ms < 0) ms = 0;
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return `${minutes} min`;
}
