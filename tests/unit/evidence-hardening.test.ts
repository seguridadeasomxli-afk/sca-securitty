import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { sanitizeImage } from "@/lib/security/image-sanitize";
import { scanBytes } from "@/lib/security/malware-scan";
import { textPath, watermarkImage, watermarkText } from "@/lib/security/watermark";

/** SEC-014: reencodificación, antimalware y marca de agua de evidencias. */
async function photoWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg()
    .withExif({ IFD0: { Make: "CamaraEspia", Model: "X1", Copyright: "Ubicacion 32.6245,-115.4523" } })
    .toBuffer();
}

describe("reencodificación (SEC-014)", () => {
  it("ataque: los metadatos EXIF (equipo, ubicación) no sobreviven", async () => {
    const input = await photoWithGps();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    expect(input.includes("CamaraEspia")).toBe(true);
    const out = await sanitizeImage(input, "image/jpeg");
    const meta = await sharp(out.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(Buffer.from(out.bytes).includes("CamaraEspia")).toBe(false);
    expect(meta.width).toBe(64);
  });

  it("ataque: un polyglot (imagen + HTML/ZIP pegado al final) pierde la carga", async () => {
    const payload = Buffer.from("<script>alert(1)</script>PK\u0003\u0004malware");
    const poly = Buffer.concat([await photoWithGps(), payload]);
    const out = Buffer.from((await sanitizeImage(poly, "image/jpeg")).bytes);
    expect(out.includes("<script>")).toBe(false);
    expect(out.includes("malware")).toBe(false);
  });

  it("ataque: bomba de descompresión (demasiados píxeles) se rechaza", async () => {
    const huge = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png({ compressionLevel: 9, palette: true }).toBuffer();
    expect(huge.byteLength).toBeLessThan(2 * 1024 * 1024); // pequeño en disco, enorme en memoria
    await expect(sanitizeImage(huge, "image/png")).rejects.toThrow();
  });

  it("limita el lado mayor y conserva PNG (firmas con transparencia)", async () => {
    const big = await sharp({ create: { width: 4000, height: 1000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const out = await sanitizeImage(big, "image/png");
    const meta = await sharp(out.bytes).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(2560);
    expect(meta.hasAlpha).toBe(true);
  });

  it("un archivo dañado se rechaza", async () => {
    const bad = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
    await expect(sanitizeImage(bad, "image/jpeg")).rejects.toThrow();
  });
});

describe("marca de agua (SEC-014)", () => {
  it("normaliza el texto a la fuente propia", () => {
    expect(watermarkText("sca josé.pérez 2026-12-16 10:00 <x>")).toBe("SCA JOSE.PEREZ 2026-12-16 10:00 _X_");
    expect(textPath("I", 0, 0, 1)).toContain("M1 0h3v1h-3z");
  });

  it("cambia los píxeles y devuelve JPEG del mismo tamaño", async () => {
    const plain = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg().toBuffer();
    const marked = await watermarkImage(plain, "SCA superadmin 2026-12-16 10:00 UTC");
    const meta = await sharp(marked).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([400, 300]);
    const stats = await sharp(marked).stats();
    expect(stats.channels[0]!.max).toBeGreaterThan(110); // trazos claros sobre el gris
    expect(stats.channels[0]!.min).toBeLessThan(80); // y su sombra
  });
});

describe("antimalware clamd (SEC-014)", () => {
  let server: net.Server;
  let port = 0;
  beforeAll(async () => {
    server = net.createServer((sock) => {
      const chunks: Buffer[] = [];
      sock.on("data", (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        if (all.length >= 14 && all.subarray(all.length - 4).readUInt32BE() === 0) {
          sock.end(all.includes("EICAR") ? "stream: Eicar-Test-Signature FOUND\0" : "stream: OK\0");
        }
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as net.AddressInfo).port;
  });
  afterAll(() => server.close());

  it("archivo limpio", async () => {
    expect(await scanBytes(Buffer.from("foto normal"), { host: "127.0.0.1", port })).toEqual({ status: "clean" });
  });

  it("ataque: firma EICAR se detecta", async () => {
    expect(await scanBytes(Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"), { host: "127.0.0.1", port })).toEqual({
      status: "infected",
      signature: "Eicar-Test-Signature",
    });
  });

  it("clamd caído → no disponible (la subida decide fallar cerrado)", async () => {
    const r = await scanBytes(Buffer.from("x"), { host: "127.0.0.1", port: 1, timeoutMs: 1000 });
    expect(r.status).toBe("unavailable");
  });

  it("sin CLAMAV_HOST se omite", async () => {
    expect(await scanBytes(Buffer.from("x"), { host: "" })).toEqual({ status: "skipped" });
  });
});
