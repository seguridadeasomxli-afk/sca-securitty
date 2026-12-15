import { describe, expect, it } from "vitest";
import { drillChips, filterQuery, fmtMinutes, nextRunDate, parseFilter, periodRange, reportPeriod } from "@/lib/analytics/filters";
import { computeNextRun } from "@/lib/analytics/schedule";
import { parseRecipients, scheduledReportSchema } from "@/lib/validation/reports";

describe("parseFilter", () => {
  it("usa los últimos 30 días y granularidad diaria por omisión", () => {
    const f = parseFilter({}, "2026-12-14");
    expect(f).toMatchObject({ desde: "2026-11-15", hasta: "2026-12-14", gran: "day" });
  });
  it("invierte fechas al revés y limita a 366 días", () => {
    expect(parseFilter({ desde: "2026-12-10", hasta: "2026-12-01" }, "2026-12-14")).toMatchObject({ desde: "2026-12-01", hasta: "2026-12-10" });
    const f = parseFilter({ desde: "2020-01-01", hasta: "2026-12-14" }, "2026-12-14");
    expect(f.desde).toBe("2025-12-14");
    expect(f.gran).toBe("month");
  });
  it("granularidad automática semanal entre 46 y 120 días", () => {
    expect(parseFilter({ desde: "2026-09-01", hasta: "2026-11-30" }, "2026-12-14").gran).toBe("week");
  });
  it("descarta valores inválidos (enum, rangos, inyección)", () => {
    const f = parseFilter({ tipo: "HACKER", hora: "25", dia: "-1", turno: "x'; DROP", sitio: "../etc", estMin: "60", estMax: "30", desde: "2026-13-40" }, "2026-12-14");
    expect(f.tipo).toBeUndefined();
    expect(f.hora).toBeUndefined();
    expect(f.dia).toBeUndefined();
    expect(f.turno).toBeUndefined();
    expect(f.sitio).toBeUndefined();
    expect(f.estMin).toBe(60);
    expect(f.estMax).toBeUndefined();
    expect(f.desde).toBe("2026-11-15");
  });
  it("acepta turnos con acentos y parámetros de drill-down", () => {
    const f = parseFilter({ turno: "Matutino", hora: "7", dia: "2", tipo: "VISITOR", atendida: "no" }, "2026-12-14");
    expect(f).toMatchObject({ turno: "Matutino", hora: 7, dia: 2, tipo: "VISITOR", atendida: "no" });
  });
});

describe("filterQuery", () => {
  it("omite vacíos y aplica cambios", () => {
    const f = parseFilter({ desde: "2026-12-01", hasta: "2026-12-07" }, "2026-12-14");
    const q = new URLSearchParams(filterQuery(f, { hora: 9, desde: "2026-12-02" }));
    expect(q.get("desde")).toBe("2026-12-02");
    expect(q.get("hora")).toBe("9");
    expect(q.has("sitio")).toBe(false);
  });
});

describe("periodRange", () => {
  it("día, semana y mes (incluye febrero bisiesto)", () => {
    expect(periodRange("2026-12-14", "day")).toEqual({ desde: "2026-12-14", hasta: "2026-12-14" });
    expect(periodRange("2026-12-14", "week")).toEqual({ desde: "2026-12-14", hasta: "2026-12-20" });
    expect(periodRange("2028-02-01", "month")).toEqual({ desde: "2028-02-01", hasta: "2028-02-29" });
  });
});

describe("reportPeriod", () => {
  it("diario = ayer", () => expect(reportPeriod("DAILY", "2026-01-01")).toEqual({ desde: "2025-12-31", hasta: "2025-12-31" }));
  it("semanal = lunes a domingo anteriores", () => {
    expect(reportPeriod("WEEKLY", "2026-12-14")).toEqual({ desde: "2026-12-07", hasta: "2026-12-13" }); // lunes
    expect(reportPeriod("WEEKLY", "2026-12-13")).toEqual({ desde: "2026-11-30", hasta: "2026-12-06" }); // domingo
  });
  it("mensual = mes anterior completo", () => {
    expect(reportPeriod("MONTHLY", "2026-03-01")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
    expect(reportPeriod("MONTHLY", "2027-01-15")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  });
});

describe("nextRunDate / computeNextRun", () => {
  it("diario: hoy si no ha llegado la hora, si no mañana", () => {
    expect(nextRunDate("DAILY", "2026-12-14", 6 * 60 + 59, 7)).toBe("2026-12-14");
    expect(nextRunDate("DAILY", "2026-12-14", 7 * 60, 7)).toBe("2026-12-15");
  });
  it("semanal: el próximo lunes", () => {
    expect(nextRunDate("WEEKLY", "2026-12-14", 60, 7)).toBe("2026-12-14");
    expect(nextRunDate("WEEKLY", "2026-12-14", 8 * 60, 7)).toBe("2026-12-21");
    expect(nextRunDate("WEEKLY", "2026-12-16", 0, 7)).toBe("2026-12-21");
    expect(nextRunDate("WEEKLY", "2026-12-20", 0, 7)).toBe("2026-12-21");
  });
  it("mensual: el día 1", () => {
    expect(nextRunDate("MONTHLY", "2026-12-01", 0, 7)).toBe("2026-12-01");
    expect(nextRunDate("MONTHLY", "2026-12-14", 0, 7)).toBe("2027-01-01");
  });
  it("convierte la hora local del sitio a UTC", () => {
    // 2026-12-14 19:00 en Tijuana (UTC-8) → siguiente 07:00 local = 15:00 UTC del 15
    const next = computeNextRun("DAILY", 7, "America/Tijuana", new Date("2026-12-15T03:00:00Z"));
    expect(next.toISOString()).toBe("2026-12-15T15:00:00.000Z");
    const cdmx = computeNextRun("DAILY", 7, "America/Mexico_City", new Date("2026-12-15T03:00:00Z"));
    expect(cdmx.toISOString()).toBe("2026-12-15T13:00:00.000Z");
  });
});

describe("drillChips y fmtMinutes", () => {
  it("etiquetas en español", () => {
    const f = parseFilter({ hora: "7", dia: "2", gafete: "no", estMin: "720" }, "2026-12-14");
    expect(drillChips(f).map((c) => c.label)).toEqual(["Hora 7:00–7:59", "Día: martes", "Permanencia ≥ 12 h", "Gafete no devuelto"]);
  });
  it("formatea minutos", () => {
    expect(fmtMinutes(null)).toBe("—");
    expect(fmtMinutes(45)).toBe("45 min");
    expect(fmtMinutes(385)).toBe("6 h 25 min");
    expect(fmtMinutes(60 * 50)).toBe("2 d 2 h");
  });
});

describe("destinatarios de reportes", () => {
  it("separa por coma, punto y coma o renglón, sin duplicados", () => {
    expect(parseRecipients("A@x.mx, b@x.mx;\na@x.mx")).toEqual(["a@x.mx", "b@x.mx"]);
  });
  it("valida correos y hora", () => {
    const bad = scheduledReportSchema.safeParse({ name: "Diario", frequency: "DAILY", format: "pdf", hour: "24", recipients: "no-es-correo" });
    expect(bad.success).toBe(false);
    const ok = scheduledReportSchema.safeParse({ name: "Diario", frequency: "DAILY", format: "pdf", hour: "7", recipients: "a@x.mx" });
    expect(ok.success && ok.data.hour).toBe(7);
  });
});
