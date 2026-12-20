import "server-only";
import PDFDocument from "pdfkit";
import { drawPdfBrandHeader, PDF_BRAND } from "@/lib/pdf/brand";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";
import type { MusterDetail } from "./queries";

const STATUS: Record<string, string> = { PRESENT: "Presente", MISSING: "NO LOCALIZADO", PENDING: "Sin confirmar" };

/** Genera el PDF del reporte de evacuación (tamaño carta, fuente Helvetica). */
export function musterPdf(d: MusterDetail, personType: (t: string) => string): Promise<Buffer> {
  const tz = d.site.timezone;
  const doc = new PDFDocument({ size: "LETTER", margin: 36, info: { Title: `Evacuación ${d.site.name}` } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  drawPdfBrandHeader(doc);
  doc.font("Helvetica-Bold").fontSize(16).fillColor(PDF_BRAND.navy).text(`Reporte de evacuación · ${d.site.name}`);
  doc.font("Helvetica").fontSize(9).fillColor(PDF_BRAND.grafito);
  doc.text(`Iniciada: ${formatSiteDateTime(d.startedAt, tz)} por ${d.startedBy}`);
  doc.text(d.closedAt ? `Cerrada: ${formatSiteDateTime(d.closedAt, tz)}` : "Estado: EN CURSO");
  doc.text(`Generado: ${formatSiteDateTime(new Date(), tz)}`);
  const c = d.counts;
  doc.moveDown(0.5).fillColor("#000").font("Helvetica-Bold").fontSize(10);
  doc.text(`En la lista: ${c.total}   Presentes: ${c.present}   Sin confirmar: ${c.pending}   No localizados: ${c.missing}   Salieron por caseta: ${c.exited}`);
  if (d.notes) doc.font("Helvetica").fontSize(9).text(`Notas: ${d.notes}`);
  doc.moveDown(0.8);

  const cols = [
    { h: "#", w: 22 },
    { h: "Nombre", w: 140 },
    { h: "Tipo", w: 62 },
    { h: "Empresa / anfitrión", w: 130 },
    { h: "Gafete", w: 50 },
    { h: "Entrada", w: 56 },
    { h: "Estado", w: 80 },
  ];
  const left = doc.page.margins.left;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const header = () => {
    let x = left;
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(8);
    for (const col of cols) {
      doc.text(col.h, x, y, { width: col.w - 4 });
      x += col.w;
    }
    doc.moveTo(left, doc.y + 2).lineTo(left + cols.reduce((s, x) => s + x.w, 0), doc.y + 2).stroke(PDF_BRAND.grafito);
    doc.y += 5;
  };
  header();
  doc.font("Helvetica").fontSize(8);
  d.rows.forEach((r, i) => {
    const status = r.status === "PENDING" && r.exitedAt ? `Salió ${formatSiteTime(r.exitedAt, tz)}` : STATUS[r.status]!;
    const cells = [
      String(i + 1),
      r.name,
      personType(r.personType),
      [r.company, r.host && `visita a ${r.host}`].filter(Boolean).join(" · "),
      r.badge ?? "",
      formatSiteTime(r.entryAt, tz),
      status,
    ];
    const h = Math.max(...cells.map((t, k) => doc.heightOfString(t, { width: cols[k]!.w - 4 }))) + 4;
    if (doc.y + h > bottom) {
      doc.addPage();
      header();
      doc.font("Helvetica").fontSize(8);
    }
    const y = doc.y;
    let x = left;
    cells.forEach((t, k) => {
      doc.fillColor(k === 6 && r.status === "MISSING" ? "#b91c1c" : "#000").font(k === 6 ? "Helvetica-Bold" : "Helvetica");
      doc.text(t, x, y, { width: cols[k]!.w - 4 });
      x += cols[k]!.w;
    });
    doc.fillColor("#000");
    doc.y = y + h;
  });
  if (d.rows.length === 0) doc.text("Nadie con entrada abierta al iniciar la evacuación.", left);
  doc.end();
  return done;
}
