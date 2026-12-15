import { localToUtc, siteMinuteOfDay, siteYmd } from "@/lib/time";
import { nextRunDate } from "./filters";

export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY";

/** Siguiente ejecución (UTC) de un reporte a partir de `now`, a la hora local indicada (puro). */
export function computeNextRun(frequency: Frequency, hour: number, timezone: string, now = new Date()): Date {
  const day = nextRunDate(frequency, siteYmd(now, timezone), siteMinuteOfDay(now, timezone), hour);
  return localToUtc(day, `${String(hour).padStart(2, "0")}:00`, timezone);
}
