import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { AccessError, resolveCheckpoint } from "@/lib/access/service";
import { registerCargoEntry } from "@/lib/cargo/service";
import type { CargoEntryInput, InspectionInput } from "@/lib/cargo/schemas";
import { availableValues } from "@/lib/catalogs/values";
import { saveRestriction } from "@/lib/catalogs/restrictions";
import { getCatalog } from "@/lib/catalogs/definitions";
import { deactivateCatalogRecord, importCatalogRows, saveCatalogRecord } from "@/lib/catalogs/service";
import { readCatalogSheet } from "@/lib/catalogs/excel";
import { PNG, loadUser, rnd } from "./helpers";

/**
 * Catálogos configurables (C5): orden, alcance por sitio, disponibilidad por sitio/caseta
 * (intersección), valores de sistema protegidos, "se comporta como" e importación Excel.
 */
let admin: CurrentUser;
let sec: CurrentUser;
let cGuard: CurrentUser;
let cCp: string;
let siteId: string;
let tijId: string;
let carrierId: string;
let exportId: string;
const createdMovements: string[] = [];

const inspection = (): InspectionInput => ({ items: Array.from({ length: 17 }, (_, i) => ({ point: i + 1, ok: true, notes: null, photo: null })), notes: null });
function cargo(o: Partial<CargoEntryInput> = {}): CargoEntryInput {
  const id = rnd(5);
  return {
    clientId: randomUUID(),
    checkpointId: cCp,
    driver: { fullName: `Chofer Cat ${id}`, licenseNumber: `LF${id}${rnd(4)}`, licenseType: "E", licenseExpiresAt: "2030-01-01", photo: PNG },
    carrierCompanyId: carrierId,
    tractorPlate: `K${id}`,
    tractorEconomic: `KP-${id}`,
    hasTrailer: true,
    trailer: { economic: `RK-${id}`, plate: `Q${id}`, type: "DRY_VAN", containerNumber: null },
    movementCode: "YARD_MOVE",
    operationTypeId: exportId,
    shipmentCode: null,
    loadedOnEntry: false,
    seals: [],
    inspection: inspection(),
    companions: [],
    ...o,
  };
}

beforeAll(async () => {
  admin = await loadUser("superadmin");
  sec = await loadUser("seguridad");
  cGuard = await loadUser("guardia.mxl7");
  cCp = cGuard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(cGuard, cCp)).siteId;
  tijId = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  carrierId = (await prisma.company.findFirstOrThrow({ where: { type: "CARRIER", status: "ACTIVE", deletedAt: null, restricted: { none: {} } } })).id;
  exportId = (await prisma.operationType.findUniqueOrThrow({ where: { code: "EXPORT" } })).id;
});

afterAll(async () => {
  await prisma.catalogRestriction.deleteMany({ where: { catalogKey: { in: ["tipos-movimiento", "tipos-operacion"] } } });
  if (createdMovements.length) await prisma.movementType.updateMany({ where: { id: { in: createdMovements } }, data: { active: false } });
});

const movementDef = getCatalog("tipos-movimiento")!;

describe("orden y alcance por sitio", () => {
  it("los valores salen en su orden configurado; un valor de otro sitio no se ofrece", async () => {
    const r = await saveCatalogRecord(movementDef, admin, null, { code: `RAIL${rnd(3)}`, name: `Maniobra ferroviaria ${rnd(3)}`, behavior: "YARD_MOVE", sortOrder: "5", siteId, active: "on" });
    expect(r.ok).toBe(true);
    createdMovements.push((r as { id: string }).id);
    const here = await availableValues("tipos-movimiento", { siteId, checkpointId: cCp });
    expect(here[0]!.id).toBe((r as { id: string }).id); // orden 5 antes que 10…
    const tij = await availableValues("tipos-movimiento", { siteId: tijId });
    expect(tij.some((v) => v.id === (r as { id: string }).id)).toBe(false);
  });

  it("seguridad no crea valores globales ni de sitios ajenos", async () => {
    const secMxl = { ...sec, siteIds: [siteId] };
    await expect(saveCatalogRecord(movementDef, secMxl, null, { code: "GLOBALX", name: "Global X", behavior: "EMPTY", sortOrder: "1", active: "on" })).rejects.toThrow(/organizacional/);
    await expect(saveCatalogRecord(movementDef, secMxl, null, { code: "TIJX", name: "Tij X", behavior: "EMPTY", sortOrder: "1", siteId: tijId, active: "on" })).rejects.toThrow(/sitio/);
    expect(await prisma.movementType.count({ where: { code: { in: ["GLOBALX", "TIJX"] } } })).toBe(0);
  });
});

describe("valores de sistema", () => {
  it("se renombran, pero no cambian clave, comportamiento ni se dan de baja", async () => {
    const load = await prisma.movementType.findUniqueOrThrow({ where: { code: "LOAD" } });
    const base = { code: "LOAD", name: load.name, behavior: "LOAD", sortOrder: String(load.sortOrder), active: "on" };
    expect((await saveCatalogRecord(movementDef, admin, load.id, { ...base, behavior: "EMPTY" })).ok).toBe(false);
    expect((await saveCatalogRecord(movementDef, admin, load.id, { ...base, code: "LOADX" })).ok).toBe(false);
    expect((await saveCatalogRecord(movementDef, admin, load.id, { ...base, active: "" })).ok).toBe(false);
    expect((await deactivateCatalogRecord(movementDef, admin, load.id)).ok).toBe(false);
    expect((await saveCatalogRecord(movementDef, admin, load.id, { ...base, name: "Carga de exportación" })).ok).toBe(true);
    await prisma.movementType.update({ where: { id: load.id }, data: { name: load.name } });
    expect((await prisma.movementType.findUniqueOrThrow({ where: { id: load.id } })).active).toBe(true);
  });
});

describe("disponibilidad por sitio y caseta", () => {
  it("se intersecta hacia abajo y el servidor rechaza lo no disponible; el histórico conserva el nombre", async () => {
    const all = await availableValues("tipos-movimiento", { siteId, checkpointId: cCp });
    const yard = all.find((v) => v.code === "YARD_MOVE")!;
    const empty = all.find((v) => v.code === "EMPTY")!;
    const load = all.find((v) => v.code === "LOAD")!;
    await saveRestriction(admin, { catalogKey: "tipos-movimiento", level: "SITE", targetId: siteId, allowedIds: [yard.id, empty.id, load.id], reason: "Prueba: sitio con tres movimientos" });
    await saveRestriction(admin, { catalogKey: "tipos-movimiento", level: "CHECKPOINT", targetId: cCp, allowedIds: [yard.id, load.id, all.find((v) => v.code === "UNLOAD")!.id], reason: "Prueba: caseta con descarga (no la permite el sitio)" });
    const here = (await availableValues("tipos-movimiento", { siteId, checkpointId: cCp })).map((v) => v.code);
    expect(here.sort()).toEqual(["LOAD", "YARD_MOVE"]);

    // Entrada con movimiento disponible → ok; con uno restringido → error claro
    const ok = await registerCargoEntry(cGuard, cargo({ movementTypeId: yard.id }));
    expect(ok.status).not.toBe("denied");
    await expect(registerCargoEntry(cGuard, cargo({ movementCode: "EMPTY", movementTypeId: empty.id }))).rejects.toThrow(/no está disponible/);
    // Sin restricciones vuelve todo; el registro creado sigue mostrando su movimiento
    await saveRestriction(admin, { catalogKey: "tipos-movimiento", level: "CHECKPOINT", targetId: cCp, allowedIds: null, reason: "Prueba: quitar restricción de caseta" });
    await saveRestriction(admin, { catalogKey: "tipos-movimiento", level: "SITE", targetId: siteId, allowedIds: null, reason: "Prueba: quitar restricción de sitio" });
    expect((await availableValues("tipos-movimiento", { siteId, checkpointId: cCp })).length).toBe(all.length);
    const rec = await prisma.cargoAccess.findFirstOrThrow({ where: { id: (ok as { cargoAccessId: string }).cargoAccessId }, include: { movementType: true } });
    expect(rec.movementType.code).toBe("YARD_MOVE");
    const hist = await prisma.configChange.count({ where: { entityType: "CatalogRestriction", entityId: `tipos-movimiento|CHECKPOINT|${cCp}` } });
    expect(hist).toBeGreaterThanOrEqual(2);
  });

  it("un valor nuevo \"se comporta como\" uno del sistema y el movimiento de la entrada no puede contradecirlo", async () => {
    const id = createdMovements[0]!;
    await expect(registerCargoEntry(cGuard, cargo({ movementCode: "LOAD", movementTypeId: id, shipmentCode: "EMB-X" }))).rejects.toBeInstanceOf(AccessError);
    const r = await registerCargoEntry(cGuard, cargo({ movementCode: "YARD_MOVE", movementTypeId: id }));
    const rec = await prisma.cargoAccess.findFirstOrThrow({ where: { id: (r as { cargoAccessId: string }).cargoAccessId } });
    expect(rec.movementTypeId).toBe(id);
  });

  it("IDOR: seguridad de MXL no restringe una caseta de TIJ (BD sin cambios)", async () => {
    const tijCp = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: tijId } })).id;
    await expect(saveRestriction({ ...sec, siteIds: [siteId] }, { catalogKey: "tipos-operacion", level: "CHECKPOINT", targetId: tijCp, allowedIds: [exportId], reason: "Intento fuera de alcance" })).rejects.toThrow(/sitio/);
    expect(await prisma.catalogRestriction.count({ where: { targetId: tijCp } })).toBe(0);
  });
});

describe("Excel", () => {
  async function book(rows: (string | number)[][]) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("x");
    ws.addRow(["Clave", "Nombre", "Orden", "Solo en el sitio (vacío = todos)", "Activo"]);
    for (const r of rows) ws.addRow(r);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
  const def = getCatalog("tipos-operacion")!;

  it("vista previa por fila con errores; no aplica nada si hay uno", async () => {
    const code = `IMP${rnd(4)}`.toUpperCase();
    const sheet = await readCatalogSheet(def, admin, await book([[code, "Importada 1", 15, "", "Sí"], ["", "Sin clave", 1, "", "Sí"], [`${code}B`, "De sitio inexistente", 2, "Sitio Fantasma", "Sí"]]));
    if ("error" in sheet) throw new Error(sheet.error);
    const r = await importCatalogRows(def, admin, sheet.rows, true);
    expect(r.applied).toBe(false);
    expect(r.results.filter((x) => x.action === "error")).toHaveLength(2);
    expect(await prisma.operationType.count({ where: { code } })).toBe(0);
  });

  it("aplica altas y actualizaciones en una transacción auditada", async () => {
    const code = `IMQ${rnd(4)}`.toUpperCase();
    const sheet = await readCatalogSheet(def, admin, await book([[code, "Importada OK", 15, "", "Sí"], ["EXPORT", "Exportación", 10, "", "Sí"]]));
    if ("error" in sheet) throw new Error(sheet.error);
    const preview = await importCatalogRows(def, admin, sheet.rows, false);
    expect(preview.results.map((x) => x.action)).toEqual(["create", "update"]);
    const audits = await prisma.auditLog.count({ where: { action: "IMPORT", entityType: "OperationType" } });
    const r = await importCatalogRows(def, admin, sheet.rows, true);
    expect(r.applied).toBe(true);
    expect(await prisma.operationType.count({ where: { code } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "IMPORT", entityType: "OperationType" } })).toBe(audits + 1);
    await prisma.operationType.updateMany({ where: { code }, data: { active: false } });
  });
});
