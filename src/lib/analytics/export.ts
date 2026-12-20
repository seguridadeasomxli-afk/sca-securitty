import "server-only";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { drawPdfBrandHeader, PDF_BRAND } from "@/lib/pdf/brand";
import { DOCUMENT_TYPE } from "@/lib/labels";
import { fmtMinutes } from "./filters";
import type { DashboardData } from "./queries";
import type { DetailColumn, DetailRow } from "./detail";

export interface ExportMeta {
  title: string;
  filters: { label: string; value: string }[];
  generatedAt: string; // texto ya formateado en la zona del sitio
  generatedBy: string;
}

const DAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

type Cell = string | number | null;
interface Table {
  title: string;
  head: string[];
  rows: Cell[][];
  /** Columna numérica que se dibuja como barra en el PDF */
  barCol?: number;
  /** Nombre de la hoja de Excel (máx. 31 caracteres). */
  sheet?: string;
}

function kpiRows(d: DashboardData): Cell[][] {
  const k = d.kpis;
  return [
    ["Accesos de personas", k.accesses],
    ["Personas únicas", k.uniquePersons],
    ["Visitantes", k.visitors],
    ["Contratistas", k.contractors],
    ["Proveedores", k.suppliers],
    ["Unidades de carga", k.cargoUnits],
    ["Vehículos ligeros", k.lightVehicles],
    ["Permanencia promedio", fmtMinutes(k.avgStayMin)],
    ["Tiempo promedio en patio", fmtMinutes(k.avgYardMin)],
    ["Alertas generadas", k.alerts],
    ["Alertas atendidas", `${k.alertsAttended} (${pct(k.alertsAttended, k.alerts) ?? "—"}%)`],
    ["Gafetes no devueltos", k.badgesNotReturned],
    ["Discrepancias de sellos", k.sealDiscrepancies],
    ["Rechazos de acceso", k.rejections],
  ];
}

/** Tablas del dashboard (las mismas para Excel y PDF). */
function dashboardTables(d: DashboardData): Table[] {
  const heat: Cell[][] = DOW_ORDER.map((dow) => [DAYS[dow]!, ...Array.from({ length: 24 }, (_, h) => d.heatmap.find((x) => x.dow === dow && x.hour === h)?.count ?? 0)]);
  return [
    { title: "Indicadores", head: ["Indicador", "Valor"], rows: kpiRows(d) },
    { title: "Tendencia", head: ["Periodo", "Entradas de personas", "Salidas de personas", "Unidades de carga", "Vehículos ligeros"], rows: d.trend.map((t) => [t.period, t.entries, t.exits, t.cargo, t.vehicles]), barCol: 1 },
    { title: "Mapa de calor (entradas por día y hora local)", sheet: "Mapa de calor", head: ["Día", ...Array.from({ length: 24 }, (_, h) => String(h))], rows: heat },
    { title: "Comparativo entre sitios", head: ["Sitio", "Personas", "Vehículos ligeros", "Carga"], rows: d.bySite.map((s) => [s.name, s.persons, s.vehicles, s.cargo]), barCol: 1 },
    { title: "Comparativo entre casetas", head: ["Sitio", "Caseta", "Personas", "Vehículos ligeros", "Carga"], rows: d.byCheckpoint.map((c) => [c.site, c.name, c.persons, c.vehicles, c.cargo]), barCol: 2 },
    { title: "Top empresas por volumen", head: ["Empresa", "Accesos"], rows: d.topCompaniesVolume.map((c) => [c.name, c.count]), barCol: 1 },
    { title: "Top empresas por permanencia", head: ["Empresa", "Promedio (min)", "Promedio", "Visitas"], rows: d.topCompaniesStay.map((c) => [c.name, c.avgMin, fmtMinutes(c.avgMin), c.count]), barCol: 1 },
    { title: "Carga por tipo de operación", head: ["Operación", "Unidades"], rows: d.cargoByOperation.map((o) => [o.name, o.count]), barCol: 1 },
    { title: "Carga por movimiento", head: ["Movimiento", "Unidades"], rows: d.cargoByMovement.map((o) => [o.name, o.count]), barCol: 1 },
    { title: "Unidades por transportista", head: ["Transportista", "Unidades"], rows: d.cargoByCarrier.map((o) => [o.name, o.count]), barCol: 1 },
    {
      title: "Tiempo de ciclo de carga",
      head: ["Tramo", "Promedio"],
      rows: [
        ["Entrada → andén", fmtMinutes(d.cycle.toDockMin)],
        ["En andén", fmtMinutes(d.cycle.atDockMin)],
        ["Andén → salida", fmtMinutes(d.cycle.toExitMin)],
        ["Ciclo total", fmtMinutes(d.cycle.totalMin)],
        ["Unidades consideradas", d.cycle.units],
      ],
    },
    {
      title: "Distribución de permanencia",
      head: ["Rango", "Registros"],
      rows: [...d.stayHistogram.map((b) => [b.label, b.count] as Cell[]), ["Casos de sobreestancia (alertas)", d.overstay.count], ["  con límite excedido", d.overstay.high]],
      barCol: 1,
    },
    { title: "Productividad por caseta", head: ["Sitio", "Caseta", "Registros"], rows: d.productivityCheckpoint.map((c) => [c.site, c.name, c.count]), barCol: 2 },
    { title: "Productividad por guardia", head: ["Guardia", "Registros", "Turnos", "Registros por turno"], rows: d.productivityGuard.map((g) => [g.name, g.count, g.shifts, g.perShift]), barCol: 3 },
    {
      title: "Cumplimiento",
      head: ["Concepto", "Realizadas", "Base", "%"],
      rows: [
        ["Inspecciones de 17 puntos a la entrada", d.compliance.entryInspections, d.compliance.cargoEntered, pct(d.compliance.entryInspections, d.compliance.cargoEntered)],
        ["Inspecciones a la salida (cargadas)", d.compliance.exitInspections, d.compliance.loadedExits, pct(d.compliance.exitInspections, d.compliance.loadedExits)],
        ["Documentos por vencer (30 días)", d.compliance.docsExpiring, null, null],
        ["Documentos vencidos recientemente", d.compliance.docsExpired, null, null],
      ],
    },
    { title: "Documentos por vencer o vencidos", sheet: "Documentos por vencer", head: ["Titular", "Documento", "Vencimiento", "Estado"], rows: d.docs.map((x) => [x.owner, DOCUMENT_TYPE[x.type] ?? x.type, x.expiresAt.slice(0, 10), x.expired ? "Vencido" : "Por vencer"]) },
  ];
}

// --- Excel ----------------------------------------------------------------------

function header(ws: ExcelJS.Worksheet, meta: ExportMeta) {
  ws.addRow([meta.title]).font = { bold: true, size: 14 };
  for (const f of meta.filters) ws.addRow([f.label, f.value]);
  ws.addRow(["Generado", `${meta.generatedAt} por ${meta.generatedBy}`]);
  ws.addRow([]);
}

function addTable(ws: ExcelJS.Worksheet, t: Table, withTitle = true) {
  if (withTitle) ws.addRow([t.title]).font = { bold: true, size: 12 };
  const h = ws.addRow(t.head);
  h.font = { bold: true };
  h.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF8" } };
    c.border = { bottom: { style: "thin", color: { argb: "FF9AA5B5" } } };
  });
  for (const r of t.rows) ws.addRow(r);
  ws.addRow([]);
}

function widths(ws: ExcelJS.Worksheet) {
  ws.columns.forEach((col) => {
    let max = 8;
    col.eachCell?.({ includeEmpty: false }, (c) => {
      const len = String(c.value ?? "").length;
      if (len > max) max = len;
    });
    col.width = Math.min(60, max + 2);
  });
}

export async function dashboardXlsx(d: DashboardData, meta: ExportMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SCA";
  wb.created = new Date();
  const tables = dashboardTables(d);
  const summary = wb.addWorksheet("Resumen");
  header(summary, meta);
  addTable(summary, tables[0]!);
  addTable(summary, tables.find((t) => t.title === "Cumplimiento")!);
  addTable(summary, tables.find((t) => t.title === "Tiempo de ciclo de carga")!);
  widths(summary);
  const used = new Set<string>();
  for (const t of tables.slice(1)) {
    if (t.title === "Cumplimiento" || t.title === "Tiempo de ciclo de carga") continue;
    let name = (t.sheet ?? t.title).replace(/[\\/?*[\]:]/g, " ").slice(0, 31);
    while (used.has(name)) name = `${name.slice(0, 29)}_${used.size}`;
    used.add(name);
    const ws = wb.addWorksheet(name);
    addTable(ws, t, false);
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: t.head.length } };
    widths(ws);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function detailXlsx(columns: DetailColumn[], rows: DetailRow[], meta: ExportMeta, truncated: boolean): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SCA";
  const ws = wb.addWorksheet("Registros");
  header(ws, meta);
  if (truncated) ws.addRow([`Se exportaron los primeros ${rows.length} registros; acota los filtros para obtener el resto.`]).font = { italic: true };
  const start = ws.rowCount + 1;
  addTable(ws, { title: "", head: columns.map((c) => c.label), rows: rows.map((r) => columns.map((c) => r.cells[c.key] ?? "")) }, false);
  ws.autoFilter = { from: { row: start, column: 1 }, to: { row: start, column: columns.length } };
  ws.views = [{ state: "frozen", ySplit: start }];
  widths(ws);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// --- PDF ------------------------------------------------------------------------

const BLUE = PDF_BRAND.navy;
const MUTED = PDF_BRAND.grafito;

function pdfDoc(meta: ExportMeta, landscape: boolean) {
  const doc = new PDFDocument({ size: "LETTER", layout: landscape ? "landscape" : "portrait", margin: 36, bufferPages: true, info: { Title: meta.title } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  drawPdfBrandHeader(doc);
  doc.font("Helvetica-Bold").fontSize(16).fillColor(PDF_BRAND.navy).text(meta.title);
  doc.font("Helvetica").fontSize(8.5).fillColor(MUTED);
  doc.text(meta.filters.map((f) => `${f.label}: ${f.value}`).join("   ·   "));
  doc.text(`Generado ${meta.generatedAt} por ${meta.generatedBy}`);
  doc.moveDown(0.6).fillColor("#000");
  return { doc, done };
}

function finish(doc: PDFKit.PDFDocument) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const bottom = doc.page.height - 24;
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED).text(`SCA · página ${i + 1} de ${range.count}`, doc.page.margins.left, bottom, {
      width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
      align: "right",
      lineBreak: false,
    });
  }
  doc.end();
}

/** Tabla con ancho por columna; salta de página y repite encabezado. */
function pdfTable(doc: PDFKit.PDFDocument, t: { title?: string; head: string[]; rows: Cell[][]; widths?: number[]; barCol?: number }) {
  const left = doc.page.margins.left;
  const usable = doc.page.width - left - doc.page.margins.right;
  const rel = t.widths ?? t.head.map((_, i) => (i === 0 ? 3 : 1.4));
  const sum = rel.reduce((a, b) => a + b, 0);
  const w = rel.map((r) => (r / sum) * usable);
  const bottom = doc.page.height - doc.page.margins.bottom - 14;
  const max = t.barCol !== undefined ? Math.max(1, ...t.rows.map((r) => Number(r[t.barCol!]) || 0)) : 1;
  if (t.title) {
    if (doc.y + 60 > bottom) doc.addPage();
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#000").text(t.title, left);
    doc.moveDown(0.25);
  }
  const head = () => {
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#000");
    let x = left;
    let h = 0;
    t.head.forEach((c, i) => {
      doc.text(c, x + 2, y, { width: w[i]! - 4, align: i === 0 ? "left" : "left" });
      h = Math.max(h, doc.heightOfString(c, { width: w[i]! - 4 }));
      x += w[i]!;
    });
    doc.moveTo(left, y + h + 2).lineTo(left + usable, y + h + 2).lineWidth(0.6).stroke(PDF_BRAND.grafito);
    doc.y = y + h + 5;
  };
  head();
  doc.font("Helvetica").fontSize(7.5);
  for (const r of t.rows) {
    const cells = r.map((c) => (c === null || c === undefined ? "" : typeof c === "number" ? c.toLocaleString("es-MX") : c));
    const h = Math.max(9, ...cells.map((c, i) => doc.heightOfString(c, { width: w[i]! - 4 }))) + 3;
    if (doc.y + h > bottom) {
      doc.addPage();
      head();
      doc.font("Helvetica").fontSize(7.5);
    }
    const y = doc.y;
    let x = left;
    cells.forEach((c, i) => {
      if (i === t.barCol) {
        const v = Number(r[i]) || 0;
        const bw = Math.max(0, ((w[i]! - 40) * v) / max);
        doc.roundedRect(x + 2, y + 1, bw, h - 5, 1.5).fill(BLUE);
        doc.fillColor("#000").text(c, x + bw + 5, y, { width: 40, lineBreak: false });
      } else {
        doc.fillColor("#000").text(c, x + 2, y, { width: w[i]! - 4 });
      }
      x += w[i]!;
    });
    doc.y = y + h;
  }
  doc.moveDown(0.8);
}

export function dashboardPdf(d: DashboardData, meta: ExportMeta): Promise<Buffer> {
  const { doc, done } = pdfDoc(meta, false);
  // Indicadores en rejilla
  const k = kpiRows(d);
  const left = doc.page.margins.left;
  const usable = doc.page.width - left - doc.page.margins.right;
  const cols = 4;
  const cw = usable / cols;
  const top = doc.y;
  k.forEach(([label, value], i) => {
    const x = left + (i % cols) * cw;
    const y = top + Math.floor(i / cols) * 40;
    doc.roundedRect(x + 2, y, cw - 6, 34, 4).lineWidth(0.6).stroke(PDF_BRAND.niebla);
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED).text(String(label), x + 8, y + 5, { width: cw - 18 });
    doc.font("Helvetica-Bold").fontSize(12).fillColor("#000").text(typeof value === "number" ? value.toLocaleString("es-MX") : String(value), x + 8, y + 17, { width: cw - 18 });
  });
  doc.y = top + Math.ceil(k.length / cols) * 40 + 10;
  doc.x = left;
  for (const t of dashboardTables(d).slice(1)) {
    if (t.title.startsWith("Mapa de calor")) {
      pdfTable(doc, { ...t, widths: [2.2, ...Array.from({ length: 24 }, () => 1)] });
      continue;
    }
    pdfTable(doc, t);
  }
  finish(doc);
  return done;
}

export function detailPdf(columns: DetailColumn[], rows: DetailRow[], meta: ExportMeta, truncated: boolean): Promise<Buffer> {
  const { doc, done } = pdfDoc(meta, true);
  if (truncated) doc.font("Helvetica-Oblique").fontSize(8).fillColor("#b45309").text(`Se incluyen los primeros ${rows.length} registros; acota los filtros para obtener el resto.`).moveDown(0.4);
  doc.font("Helvetica").fontSize(8.5).fillColor("#000").text(`${rows.length.toLocaleString("es-MX")} registro(s)`).moveDown(0.3);
  pdfTable(doc, { head: columns.map((c) => c.label), rows: rows.map((r) => columns.map((c) => r.cells[c.key] ?? "")), widths: columns.map((c) => c.width ?? 10) });
  finish(doc);
  return done;
}

