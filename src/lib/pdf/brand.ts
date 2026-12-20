import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Colores del kit de marca SCA para documentos PDF (Helvetica es el respaldo oficial de Poppins). */
export const PDF_BRAND = {
  navy: "#1F2E6E",
  noche: "#16204A",
  verde: "#14B8A6",
  grafito: "#5B6472",
  niebla: "#E3E7ED",
} as const;

let logo: Buffer | null | undefined;
function brandLogo(): Buffer | null {
  if (logo === undefined) {
    try {
      logo = readFileSync(path.join(process.cwd(), "public/brand/pdf/isologo-horizontal-color.png"));
    } catch {
      logo = null; // sin el archivo el reporte sale igual, solo sin logotipo
    }
  }
  return logo;
}

/**
 * Encabezado de marca: isologo a la izquierda (120 pt, tamaño mínimo del manual) y una línea
 * fina Gris Niebla debajo. Deja el cursor listo para el título del documento.
 */
export function drawPdfBrandHeader(doc: PDFKit.PDFDocument) {
  const left = doc.page.margins.left;
  const top = doc.page.margins.top;
  const width = doc.page.width - left - doc.page.margins.right;
  const img = brandLogo();
  const h = img ? 120 * (229 / 696) : 0; // proporción del PNG recortado
  if (img) doc.image(img, left, top, { width: 120 });
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(PDF_BRAND.grafito)
    .text("Sistema de Control de Accesos", left, top + h / 2 - 4, { width, align: "right", lineBreak: false });
  const y = top + Math.max(h, 12) + 10;
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(0.75).stroke(PDF_BRAND.niebla);
  doc.x = left;
  doc.y = y + 12;
}
