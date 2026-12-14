import { describe, expect, it } from "vitest";
import { formatDuration, formatSiteDateTime, formatSiteTime, localToUtc, siteDayRangeUtc, siteHourAndWeekday, siteYmd } from "@/lib/time";

describe("zonas horarias por sitio", () => {
  const instant = new Date("2026-12-14T15:30:00Z");

  it("muestra el mismo instante en la hora local de cada sitio", () => {
    expect(formatSiteTime(instant, "America/Tijuana")).toBe("07:30"); // PST UTC-8
    expect(formatSiteTime(instant, "America/Mexico_City")).toBe("09:30"); // UTC-6 sin horario de verano
    expect(formatSiteDateTime(instant, "America/Tijuana")).toBe("14/12/2026, 07:30");
  });

  it("aplica horario de verano solo en la zona fronteriza", () => {
    const summer = new Date("2026-07-01T15:30:00Z");
    expect(formatSiteTime(summer, "America/Tijuana")).toBe("08:30"); // PDT UTC-7
    expect(formatSiteTime(summer, "America/Mexico_City")).toBe("09:30");
  });

  it("convierte hora local a UTC respetando el cambio de horario", () => {
    // 8 de marzo de 2026: inicia el horario de verano en Tijuana a las 02:00
    expect(localToUtc("2026-03-07", "06:00", "America/Tijuana").toISOString()).toBe("2026-03-07T14:00:00.000Z");
    expect(localToUtc("2026-03-08", "06:00", "America/Tijuana").toISOString()).toBe("2026-03-08T13:00:00.000Z");
    expect(localToUtc("2026-03-08", "06:00", "America/Mexico_City").toISOString()).toBe("2026-03-08T12:00:00.000Z");
  });

  it("el día local tiene 23 o 25 horas en días de cambio de horario", () => {
    const hours = (r: { start: Date; end: Date }) => (r.end.getTime() - r.start.getTime()) / 3_600_000;
    expect(hours(siteDayRangeUtc("2026-03-08", "America/Tijuana"))).toBe(23);
    expect(hours(siteDayRangeUtc("2026-11-01", "America/Tijuana"))).toBe(25);
    expect(hours(siteDayRangeUtc("2026-11-01", "America/Mexico_City"))).toBe(24);
  });

  it("calcula fecha, hora y día de la semana locales", () => {
    const lateNightUtc = new Date("2026-12-14T03:00:00Z"); // 13 dic 19:00 en Tijuana, 21:00 en CDMX
    expect(siteYmd(lateNightUtc, "America/Tijuana")).toBe("2026-12-13");
    expect(siteYmd(lateNightUtc, "UTC")).toBe("2026-12-14");
    expect(siteHourAndWeekday(lateNightUtc, "America/Mexico_City")).toEqual({ hour: 21, weekday: 0 });
  });

  it("rechaza fechas inválidas", () => {
    expect(() => localToUtc("2026-13", "06:00", "America/Tijuana")).toThrow();
  });

  it("formatea duraciones de permanencia", () => {
    expect(formatDuration(45 * 60_000)).toBe("45 min");
    expect(formatDuration(135 * 60_000)).toBe("2 h 15 min");
    expect(formatDuration(26 * 3_600_000)).toBe("1 d 2 h");
    expect(formatDuration(-5)).toBe("0 min");
  });
});
