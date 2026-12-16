import "./helpers";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import type { CurrentUser } from "@/lib/auth/session";

/** SEC-014: evidencias reencodificadas, ligadas a usuario y sitio, vistas auditadas. */
const current: { user: CurrentUser | null } = { user: null };
vi.mock("@/lib/auth/session", async () => {
  const { ForbiddenError } = await import("@/lib/auth/errors");
  return { ForbiddenError, getCurrentUser: async () => current.user, getSessionUser: async () => current.user, requirePermission: async () => current.user };
});

import { GET } from "@/app/api/evidencias/[id]/route";
import { prisma } from "@/lib/db";
import { EvidenceError, evidenceUrl, getObject, latestEvidenceUrls, purgeEvidences, storeEvidence } from "@/lib/storage";
import { loadUser } from "./helpers";

let admin: CurrentUser; // alcance global
let supMxl: CurrentUser; // solo Mexicali
let supTij: CurrentUser; // solo Tijuana
const created: string[] = [];

async function jpegWithExif(): Promise<string> {
  const buf = await sharp({ create: { width: 120, height: 90, channels: 3, background: { r: 30, g: 140, b: 200 } } })
    .jpeg()
    .withExif({ IFD0: { Make: "CamaraEspia", Copyright: "GPS 32.6245,-115.4523" } })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

async function store(kind: "PERSON_PHOTO" | "ID_PHOTO", siteCode = "MXL", dataUrl?: string): Promise<string> {
  const id = await prisma.$transaction((tx) => storeEvidence(tx, { kind, entityType: "Test", entityId: "sec014", dataUrl: dataUrl ?? PNG_DATA, uploadedById: admin.id, siteCode }));
  created.push(id);
  return id;
}

const PNG_DATA = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function get(url: string, as: CurrentUser) {
  current.user = as;
  const id = url.split("/")[3]!.split("?")[0]!;
  return GET(new Request(`http://localhost:3000${url}`), { params: Promise.resolve({ id }) });
}

beforeAll(async () => {
  [admin, supMxl, supTij] = await Promise.all([loadUser("superadmin"), loadUser("supervisor.mxl"), loadUser("supervisor.tij")]);
});

afterAll(async () => {
  await purgeEvidences(created);
  await prisma.$executeRawUnsafe(`DELETE FROM evidences WHERE "entityType" = 'Test'`).catch(() => undefined); // las filas purgadas son de prueba
  delete process.env.CLAMAV_HOST;
  delete process.env.CLAMAV_PORT;
});

describe("al guardar (SEC-014)", () => {
  it("ataque: la foto con EXIF/GPS se guarda sin metadatos y con su sitio", async () => {
    const id = await store("PERSON_PHOTO", "MXL", await jpegWithExif());
    const ev = await prisma.evidence.findUniqueOrThrow({ where: { id } });
    const bytes = Buffer.from(await getObject(ev.objectKey));
    expect(bytes.includes("CamaraEspia")).toBe(false);
    expect((await sharp(bytes).metadata()).exif).toBeUndefined();
    expect(ev.sizeBytes).toBe(bytes.byteLength);
    const site = await prisma.site.findUniqueOrThrow({ where: { code: "MXL" } });
    expect(ev.siteId).toBe(site.id);
  });

  it("ataque: un PDF (o cualquier no-imagen) ya no se acepta como evidencia", async () => {
    const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.7\n/JavaScript (app.alert(1))").toString("base64")}`;
    await expect(store("PERSON_PHOTO", "MXL", pdf)).rejects.toBeInstanceOf(EvidenceError);
  });

  it("ataque: SVG con script, HTML disfrazado de imagen y tipo declarado falso se rechazan", async () => {
    const b64 = (t: string) => Buffer.from(t).toString("base64");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch('/api/monitor')</script></svg>`;
    await expect(store("PERSON_PHOTO", "MXL", `data:image/svg+xml;base64,${b64(svg)}`)).rejects.toBeInstanceOf(EvidenceError);
    await expect(store("PERSON_PHOTO", "MXL", `data:image/png;base64,${b64(svg)}`)).rejects.toBeInstanceOf(EvidenceError);
    await expect(store("PERSON_PHOTO", "MXL", `data:image/jpeg;base64,${b64("<html><script>alert(1)</script></html>")}`)).rejects.toBeInstanceOf(EvidenceError);
  });

  it("ataque: con antivirus configurado, un archivo infectado se rechaza y alerta", async () => {
    const server = net.createServer((s) => s.on("data", (d) => d.subarray(-4).readUInt32BE() === 0 && s.end("stream: Win.Test.EICAR_HDB-1 FOUND\0")));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.CLAMAV_HOST = "127.0.0.1";
    process.env.CLAMAV_PORT = String((server.address() as net.AddressInfo).port);
    try {
      const before = await prisma.securityAlert.count({ where: { type: "MALWARE" } });
      await expect(store("PERSON_PHOTO")).rejects.toThrow("antivirus");
      expect(await prisma.securityAlert.count({ where: { type: "MALWARE" } })).toBe(before + 1);
      // clamd caído: falla cerrado
      process.env.CLAMAV_PORT = "1";
      await expect(store("PERSON_PHOTO")).rejects.toThrow("antivirus no disponible");
    } finally {
      delete process.env.CLAMAV_HOST;
      delete process.env.CLAMAV_PORT;
      server.close();
    }
  });
});

describe("al servir (SEC-014)", () => {
  it("el dueño de la URL la ve y la vista queda auditada una vez por hora", async () => {
    const id = await store("PERSON_PHOTO");
    const url = evidenceUrl(id, supMxl.id);
    expect((await get(url, supMxl)).status).toBe(200);
    expect((await get(url, supMxl)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "EVIDENCE_VIEW", entityId: id, userId: supMxl.id } })).toBe(1);
  });

  it("ataque: una URL firmada copiada a otra cuenta no sirve", async () => {
    const id = await store("PERSON_PHOTO");
    const url = evidenceUrl(id, supMxl.id);
    const res = await get(url, admin);
    expect(res.status).toBe(403);
  });

  it("ataque: usuario de otro sitio con URL firmada para él tampoco la ve", async () => {
    const id = await store("PERSON_PHOTO", "MXL");
    expect((await get(evidenceUrl(id, supTij.id), supTij)).status).toBe(404);
    expect((await get(evidenceUrl(id, admin.id), admin)).status).toBe(200);
  });

  it("ataque: URL vencida o alterada", async () => {
    const id = await store("PERSON_PHOTO");
    expect((await get(evidenceUrl(id, supMxl.id, -5), supMxl)).status).toBe(403);
    expect((await get(evidenceUrl(id, supMxl.id).replace(/s=[^&]+/, "s=AAAA"), supMxl)).status).toBe(403);
  });

  it("la identificación se sirve con marca de agua del usuario y sin caché", async () => {
    const id = await store("ID_PHOTO", "MXL", await jpegWithExif());
    const ev = await prisma.evidence.findUniqueOrThrow({ where: { id } });
    const stored = Buffer.from(await getObject(ev.objectKey));
    const res = await get(evidenceUrl(id, supMxl.id), supMxl);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const served = Buffer.from(await res.arrayBuffer());
    expect(served.equals(stored)).toBe(false);
    expect((await sharp(served).metadata()).width).toBe(120);
  });

  it("latestEvidenceUrls firma para el usuario de la petición; sin usuario no da URLs", async () => {
    const id = await store("PERSON_PHOTO");
    current.user = supMxl;
    const url = (await latestEvidenceUrls("Test", ["sec014"])).get("sec014")?.PERSON_PHOTO;
    expect(url).toBeDefined();
    expect((await get(url!, supMxl)).status).toBe(200);
    current.user = null;
    expect((await latestEvidenceUrls("Test", ["sec014"])).size).toBe(0);
    expect(id).toBeTruthy();
  });
});
