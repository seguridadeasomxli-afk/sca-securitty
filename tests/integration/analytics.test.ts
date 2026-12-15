import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { detailRows } from "@/lib/analytics/detail";
import { describeFilter } from "@/lib/analytics/describe";
import { dashboardPdf, dashboardXlsx, detailXlsx } from "@/lib/analytics/export";
import { parseFilter } from "@/lib/analytics/filters";
import { dashboard } from "@/lib/analytics/queries";
import { claimDueReports, runScheduledReport } from "@/lib/analytics/reports";
import { analyticsScope } from "@/lib/analytics/scope";
import { loadUser } from "./helpers";

let manager: CurrentUser;
let supTij: CurrentUser;
let mxl: { id: string; timezone: string };
let tij: { id: string };
const created: string[] = [];

beforeAll(async () => {
  process.env.SMTP_HOST = ""; // nunca enviar correo real desde las pruebas
  manager = await loadUser("seguridad");
  supTij = await loadUser("supervisor.tij");
  mxl = await prisma.site.findFirstOrThrow({ where: { code: "MXL" }, select: { id: true, timezone: true } });
  tij = await prisma.site.findFirstOrThrow({ where: { code: "TIJ" }, select: { id: true } });
});

afterAll(async () => {
  await prisma.scheduledReport.deleteMany({ where: { id: { in: created } } });
});

describe("analítica", () => {
  it("los indicadores coinciden con el listado de drill-down (las listas incluyen rechazos)", async () => {
    const { siteIds, filter } = await analyticsScope(manager, { sitio: mxl.id });
    expect(siteIds).toEqual([mxl.id]);
    const d = await dashboard(siteIds, filter);
    expect(d.kpis.accesses).toBeGreaterThan(0);
    const all = await detailRows("personas", siteIds, filter, { page: 1 });
    const denied = await detailRows("personas", siteIds, { ...filter, estatus: "DENIED" }, { page: 1 });
    expect(all.total).toBe(d.kpis.accesses + denied.total);
    const visitors = await detailRows("personas", siteIds, { ...filter, tipo: "VISITOR" }, { page: 1 });
    const visitorsDenied = await detailRows("personas", siteIds, { ...filter, tipo: "VISITOR", estatus: "DENIED" }, { page: 1 });
    expect(visitors.total - visitorsDenied.total).toBe(d.kpis.visitors);
    expect(d.trend.reduce((s, t) => s + t.entries, 0)).toBe(d.kpis.accesses);
    expect(all.rows[0]?.href).toMatch(/^\/registros\//);
  });

  it("el mapa de calor usa la hora local del sitio y coincide con su drill-down", async () => {
    const { siteIds, filter } = await analyticsScope(manager, { sitio: mxl.id });
    const d = await dashboard(siteIds, filter);
    const cell = [...d.heatmap].sort((a, b) => b.count - a.count)[0]!;
    // Turno matutino en la demo: la hora pico local está entre 6 y 8, no desplazada por UTC
    expect(cell.hour).toBeGreaterThanOrEqual(5);
    expect(cell.hour).toBeLessThanOrEqual(9);
    const f = { ...filter, hora: cell.hour, dia: cell.dow };
    const list = await detailRows("personas", siteIds, f, { page: 1 });
    const denied = await detailRows("personas", siteIds, { ...f, estatus: "DENIED" }, { page: 1 });
    expect(list.total - denied.total).toBe(cell.count);
  });

  it("los filtros de caseta y fechas acotan los totales", async () => {
    const { siteIds, filter } = await analyticsScope(manager, { sitio: mxl.id });
    const all = await dashboard(siteIds, filter);
    const cp = all.byCheckpoint.find((c) => c.persons > 0)!;
    const byCp = await dashboard(siteIds, { ...filter, caseta: cp.id });
    expect(byCp.kpis.accesses).toBe(cp.persons);
    const oneDay = await dashboard(siteIds, { ...filter, desde: filter.hasta });
    expect(oneDay.kpis.accesses).toBeLessThan(all.kpis.accesses);
    expect(oneDay.trend.length).toBeLessThanOrEqual(1);
  });

  it("respeta el alcance: un supervisor de Tijuana no ve Mexicali", async () => {
    const own = await analyticsScope(supTij, {});
    expect(own.siteIds).toEqual([tij.id]);
    const other = await analyticsScope(supTij, { sitio: mxl.id });
    expect(other.siteIds).toEqual([]);
    const d = await dashboard(other.siteIds, other.filter);
    expect(d.kpis.accesses).toBe(0);
    expect(d.bySite).toEqual([]);
  });

  it("ignora una caseta que no pertenece a los sitios del filtro", async () => {
    const cpTij = await prisma.checkpoint.findFirstOrThrow({ where: { siteId: tij.id } });
    const { filter } = await analyticsScope(manager, { sitio: mxl.id, caseta: cpTij.id });
    expect(filter.caseta).toBeUndefined();
  });

  it("exporta Excel y PDF válidos", async () => {
    const { siteIds, filter } = await analyticsScope(manager, { sitio: mxl.id });
    const d = await dashboard(siteIds, filter);
    const meta = { title: "Prueba", filters: await describeFilter(filter, siteIds), generatedAt: "hoy", generatedBy: "pruebas" };
    expect(meta.filters.find((x) => x.label === "Sitios")?.value).toBe("Mexicali");
    const xlsx = await dashboardXlsx(d, meta);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toContain("Resumen");
    expect(wb.getWorksheet("Resumen")!.getCell("A1").value).toBe("Prueba");
    const pdf = await dashboardPdf(d, meta);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const det = await detailRows("carga", siteIds, filter, { all: true });
    const dx = await detailXlsx(det.columns, det.rows, meta, false);
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(dx as unknown as ArrayBuffer);
    const ws = wb2.getWorksheet("Registros")!;
    expect(ws.actualRowCount).toBeGreaterThanOrEqual(det.total);
  });
});

describe("reportes programados", () => {
  it("se reclaman una sola vez y se generan con el alcance del creador", async () => {
    const r = await prisma.scheduledReport.create({
      data: {
        name: "Prueba integración",
        frequency: "DAILY",
        format: "xlsx",
        hour: 7,
        timezone: mxl.timezone,
        filters: { sitio: mxl.id },
        recipients: ["pruebas@demo-logistica.example.mx"],
        nextRunAt: new Date(Date.now() - 60_000),
        createdById: manager.id,
      },
    });
    created.push(r.id);
    const [a, b] = await Promise.all([claimDueReports(), claimDueReports()]);
    const claims = [...a, ...b].filter((c) => c.id === r.id);
    expect(claims).toHaveLength(1);
    const after = await prisma.scheduledReport.findUniqueOrThrow({ where: { id: r.id } });
    expect(after.nextRunAt!.getTime()).toBeGreaterThan(Date.now());

    const res = await runScheduledReport(r.id);
    expect(res.status).toBe("OK");
    expect(res.sent).toBe(false); // dominio reservado
    expect(res.file).toMatch(/\.xlsx$/);
    const done = await prisma.scheduledReport.findUniqueOrThrow({ where: { id: r.id } });
    expect(done.lastStatus).toBe("OK");
    const audit = await prisma.auditLog.findFirst({ where: { entityType: "ScheduledReport", entityId: r.id, action: "EXPORT" } });
    expect(audit).not.toBeNull();
  });

  it("falla sin reintentos si el creador ya no tiene permiso", async () => {
    const guard = await loadUser("guardia.mxl1");
    const r = await prisma.scheduledReport.create({
      data: { name: "Sin permiso", frequency: "DAILY", format: "pdf", timezone: mxl.timezone, recipients: ["x@demo-logistica.example.mx"], createdById: guard.id },
    });
    created.push(r.id);
    const res = await runScheduledReport(r.id);
    expect(res.status).toBe("ERROR");
    const done = await prisma.scheduledReport.findUniqueOrThrow({ where: { id: r.id } });
    expect(done.lastStatus).toBe("ERROR");
    expect(done.lastError).toMatch(/permiso/);
  });
});

it("parseFilter de reportes usa el periodo pedido", () => {
  expect(parseFilter({ desde: "2026-12-07", hasta: "2026-12-13" }, "2026-12-14")).toMatchObject({ desde: "2026-12-07", hasta: "2026-12-13", gran: "day" });
});
