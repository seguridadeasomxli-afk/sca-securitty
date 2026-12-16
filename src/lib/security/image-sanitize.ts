import sharp from "sharp";

/**
 * Reencodificación de evidencias (SEC-014, D-S20). Decodificar y volver a codificar los píxeles
 * elimina EXIF/XMP/IPTC (GPS, modelo del equipo, fecha), perfiles y cualquier dato ajeno a la
 * imagen (polyglots, cargas escondidas tras el fin del archivo). La orientación EXIF se aplica
 * antes de descartarla.
 */
export const MAX_INPUT_PIXELS = 40_000_000; // ~ 7700×5200: evita bombas de descompresión
export const MAX_SIDE = 2560;

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

export async function sanitizeImage(bytes: Uint8Array, mime: ImageMime): Promise<{ bytes: Uint8Array; mime: ImageMime }> {
  const img = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error", sequentialRead: true })
    .rotate()
    .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true });
  // sharp no copia metadatos salvo que se pida con withMetadata/keepExif
  const out =
    mime === "image/png"
      ? await img.png({ compressionLevel: 8 }).toBuffer()
      : mime === "image/webp"
        ? await img.webp({ quality: 85 }).toBuffer()
        : await img.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  return { bytes: new Uint8Array(out), mime };
}
