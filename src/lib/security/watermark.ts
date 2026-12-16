import sharp from "sharp";

/**
 * Marca de agua visible para documentos de identidad (SEC-014, D-S20): quién la vio y cuándo,
 * repetida en diagonal. Se aplica al servir (no se guarda), así cada copia filtrada apunta a la
 * cuenta que la abrió. Usa una fuente de mapa de bits 5×7 propia: no depende de fuentes del
 * sistema (la imagen de producción no las trae).
 */
const GLYPHS: Record<string, string> = {
  A: "01110 10001 10001 11111 10001 10001 10001",
  B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110",
  D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111",
  F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111",
  H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110",
  J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 10001 11001 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101",
  R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110",
  T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 10101 01010",
  X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100",
  Z: "11111 00001 00010 00100 01000 10000 11111",
  "0": "01110 10001 10011 10101 11001 10001 01110",
  "1": "00100 01100 00100 00100 00100 00100 01110",
  "2": "01110 10001 00001 00010 00100 01000 11111",
  "3": "11111 00010 00100 00010 00001 10001 01110",
  "4": "00010 00110 01010 10010 11111 00010 00010",
  "5": "11111 10000 11110 00001 00001 10001 01110",
  "6": "00110 01000 10000 11110 10001 10001 01110",
  "7": "11111 00001 00010 00100 01000 01000 01000",
  "8": "01110 10001 10001 01110 10001 10001 01110",
  "9": "01110 10001 10001 01111 00001 00010 01100",
  ".": "00000 00000 00000 00000 00000 01100 01100",
  ":": "00000 01100 01100 00000 01100 01100 00000",
  "-": "00000 00000 00000 11111 00000 00000 00000",
  _: "00000 00000 00000 00000 00000 00000 11111",
  "/": "00001 00010 00010 00100 01000 01000 10000",
  " ": "00000 00000 00000 00000 00000 00000 00000",
};

/** Normaliza a los caracteres de la fuente (mayúsculas, sin acentos; el resto → `_`). */
export function watermarkText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9.:\-_/ ]/g, "_");
}

/** Trazo SVG (rectángulos) del texto a escala `px` por punto, desde (x, y). */
export function textPath(text: string, x: number, y: number, px: number): string {
  let d = "";
  [...watermarkText(text)].forEach((ch, i) => {
    const rows = GLYPHS[ch]!.split(" ");
    rows.forEach((row, r) => {
      // tramos horizontales contiguos: menos rectángulos que píxel por píxel
      for (const m of row.matchAll(/1+/g)) {
        const w = m[0].length * px;
        d += `M${x + (i * 6 + m.index) * px} ${y + r * px}h${w}v${px}h-${w}z`;
      }
    });
  });
  return d;
}

export async function watermarkImage(bytes: Uint8Array, text: string): Promise<Uint8Array> {
  const base = sharp(bytes);
  const { width = 640, height = 480 } = await base.metadata();
  const px = Math.max(2, Math.round(Math.min(width, height) / 220));
  const label = watermarkText(text);
  const lineW = label.length * 6 * px;
  const stepY = 7 * px * 6;
  const diag = Math.ceil(Math.hypot(width, height));
  let d = "";
  for (let y = -diag, row = 0; y < diag; y += stepY, row++) {
    for (let x = -diag + (row % 2) * (lineW / 2); x < diag; x += lineW + 12 * px) d += textPath(label, Math.round(x), y, px);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<g transform="translate(${width / 2} ${height / 2}) rotate(-30)">
<path d="${d}" fill="#000" fill-opacity="0.28" transform="translate(${px / 2} ${px / 2})"/>
<path d="${d}" fill="#fff" fill-opacity="0.45"/>
</g></svg>`;
  const out = await base.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 85 }).toBuffer();
  return new Uint8Array(out);
}
