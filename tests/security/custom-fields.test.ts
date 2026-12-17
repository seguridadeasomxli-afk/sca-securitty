import "./helpers";
/**
 * Campos personalizados en registros (C7, D-058): solo el superadministrador define campos;
 * seguridad vincula en sus sitios (no en otros ni a nivel organización); lo apagado arriba no se
 * reactiva abajo; obligatorios y validación en el servidor; datos personales cifrados en la BD y
 * en null al anonimizar; el registro cerrado no permite cambiar sus valores.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { registerExit, registerExternalEntry, resolveCheckpoint } from "@/lib/access/service";
import type { ExternalEntryInput } from "@/lib/access/schemas";
import { saveBinding, saveDefinition } from "@/lib/custom-fields/admin";
import { activeCustomFields, customFieldFilter, displayCustomFields } from "@/lib/custom-fields/service";
import { anonymizePerson, exportPersonData } from "@/lib/privacy/arco";
import { PNG, loadUser, ownerClient } from "./helpers";

let admin: CurrentUser;
let sec: CurrentUser;
let secMxl: CurrentUser;
let guard: CurrentUser;
let cpId: string;
let siteId: string;
let tij: string;
let orgId: string;
const suffix = Date.now().toString(36).slice(-5);
const KPO = `oc_${suffix}`;
const KRFC = `rfc_${suffix}`;
let poId: string;
let rfcId: string;

async function external(custom: Record<string, string | number | boolean | null>, personType: ExternalEntryInput["personType"] = "SUPPLIER"): Promise<ExternalEntryInput> {
  const ine = await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } });
  const host = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } });
  const badge = await prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type: personType === "VISITOR" ? "VISITOR" : personType, deletedAt: null } });
  return {
    clientId: randomUUID(),
    checkpointId: cpId,
    personType,
    fullName: `Proveedor Campos ${randomUUID().slice(0, 6)}`,
    idTypeId: ine.id,
    idNumber: `CAMPOS${Date.now()}${Math.floor(Math.random() * 1000)}`,
    companyName: "Proveedora de Prueba S.A.",
    hostEmployeeId: host.id,
    reasonText: "Entrega de prueba",
    authorizedBy: "Anfitrión de prueba",
    badgeId: badge.id,
    items: [],
    personPhoto: PNG,
    idPhoto: PNG,
    signature: PNG,
    privacyAccepted: true,
    // «Orden de compra» del seed es obligatoria para proveedores
    customFields: personType === "SUPPLIER" ? { orden_compra: "OC-0001", ...custom } : custom,
  };
}

beforeAll(async () => {
  admin = await loadUser("superadmin");
  sec = await loadUser("seguridad");
  guard = await loadUser("guardia.mxl1");
  cpId = guard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(guard, cpId)).siteId;
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  orgId = (await prisma.site.findUniqueOrThrow({ where: { id: siteId } })).organizationId;
  secMxl = { ...sec, siteIds: [siteId] };
});

afterAll(async () => {
  const ids = [poId, rfcId].filter(Boolean);
  await prisma.customFieldBinding.deleteMany({ where: { definitionId: { in: ids } } });
  await prisma.customFieldDefinition.updateMany({ where: { id: { in: ids } }, data: { active: false } });
});

describe("definiciones", () => {
  it("solo config.build define campos; claves fijas y reservadas se rechazan", async () => {
    await expect(saveDefinition(sec, { entity: "ACCESS_RECORD", key: KPO, label: "Orden de compra", type: "TEXT" })).rejects.toThrow();
    expect(await prisma.customFieldDefinition.count({ where: { key: KPO } })).toBe(0);
    await expect(saveDefinition(admin, { entity: "ACCESS_RECORD", key: "id_number", label: "Duplicado", type: "TEXT" })).rejects.toThrow(/fijo/);
    await expect(saveDefinition(admin, { entity: "ACCESS_RECORD", key: "__proto__", label: "Malo", type: "TEXT" })).rejects.toThrow();
    const po = await saveDefinition(admin, { entity: "ACCESS_RECORD", key: KPO, label: "Orden de compra", type: "TEXT", appliesTo: ["SUPPLIER"], validation: { pattern: "^OC-\\d{4,8}$" } });
    const rfc = await saveDefinition(admin, { entity: "ACCESS_RECORD", key: KRFC, label: "RFC personal", type: "TEXT", personalData: true });
    poId = po.id;
    rfcId = rfc.id;
    expect(po.version).toBe(1);
    const again = await saveDefinition(admin, { id: po.id, entity: "ACCESS_RECORD", key: KPO, label: "Orden de compra (OC)", type: "TEXT", appliesTo: ["SUPPLIER"], validation: { pattern: "^OC-\\d{4,8}$" } });
    expect(again.version).toBe(2);
    await expect(saveDefinition(admin, { id: po.id, entity: "ACCESS_RECORD", key: `${KPO}x`, label: "Otra", type: "TEXT" })).rejects.toThrow(/clave/);
    expect(await prisma.configChange.count({ where: { entityType: "CustomFieldDefinition", entityId: `ACCESS_RECORD.${KPO}` } })).toBe(2);
  });
});

describe("vinculaciones", () => {
  it("seguridad vincula en su sitio, no en otro sitio ni en la organización (IDOR)", async () => {
    const tijCp = await prisma.checkpoint.findFirstOrThrow({ where: { siteId: tij, deletedAt: null } });
    await expect(saveBinding(secMxl, { definitionId: poId, level: "CHECKPOINT", targetId: tijCp.id, state: "ACTIVE", reason: "Intento cruzado" })).rejects.toThrow();
    await expect(saveBinding(secMxl, { definitionId: poId, level: "ORGANIZATION", targetId: orgId, state: "ACTIVE", reason: "Intento organización" })).rejects.toThrow();
    expect(await prisma.customFieldBinding.count({ where: { definitionId: poId } })).toBe(0);
    await saveBinding(secMxl, { definitionId: poId, level: "CHECKPOINT", targetId: cpId, state: "ACTIVE", required: true, reason: "Proveedores con OC" });
    await saveBinding(secMxl, { definitionId: rfcId, level: "CHECKPOINT", targetId: cpId, state: "ACTIVE", reason: "RFC opcional" });
    const f = await activeCustomFields("ACCESS_RECORD", { siteId, checkpointId: cpId }, "SUPPLIER");
    expect(f.find((x) => x.key === KPO)?.required).toBe(true);
    expect((await activeCustomFields("ACCESS_RECORD", { siteId, checkpointId: cpId }, "VISITOR")).some((x) => x.key === KPO)).toBe(false);
  });

  it("lo apagado en el sitio no se reactiva en la caseta", async () => {
    await saveBinding(secMxl, { definitionId: rfcId, level: "SITE", targetId: siteId, state: "INACTIVE", reason: "Apagado en sitio" });
    expect((await activeCustomFields("ACCESS_RECORD", { siteId, checkpointId: cpId })).some((x) => x.key === KRFC)).toBe(false);
    await saveBinding(secMxl, { definitionId: rfcId, level: "SITE", targetId: siteId, state: "INHERIT", reason: "Volver a heredar" });
    expect((await activeCustomFields("ACCESS_RECORD", { siteId, checkpointId: cpId })).some((x) => x.key === KRFC)).toBe(true);
  });
});

describe("captura", () => {
  let recordId: string;
  let personId: string;

  it("obligatorio, formato y campos ajenos se validan en el servidor sin tocar la BD", async () => {
    const before = await prisma.accessRecord.count();
    await expect(registerExternalEntry(guard, await external({}))).rejects.toThrow(/Orden de compra/);
    await expect(registerExternalEntry(guard, await external({ [KPO]: "XYZ" }))).rejects.toThrow(/formato/);
    await expect(registerExternalEntry(guard, await external({ [KPO]: "OC-12345", campo_inventado: "x" }))).rejects.toThrow(/no permitidos/);
    expect(await prisma.accessRecord.count()).toBe(before);
  });

  it("guarda el valor, cifra el dato personal y lo enmascara al mostrar", async () => {
    const r = await registerExternalEntry(guard, await external({ [KPO]: "OC-12345", [KRFC]: "GODE561231GR8" }));
    if (r.status !== "ok") throw new Error("entrada");
    recordId = r.recordId;
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: recordId } });
    personId = rec.personId!;
    const cf = rec.customFields as Record<string, unknown>;
    expect(cf[KPO]).toBe("OC-12345");
    expect(String(cf[KRFC])).not.toContain("GODE561231GR8");
    expect(rec.customFieldsVersion).toBeGreaterThanOrEqual(1);
    const shown = await displayCustomFields("ACCESS_RECORD", rec.customFields);
    expect(shown.find((f) => f.key === KRFC)?.value).not.toContain("GODE561231");
    const filter = await customFieldFilter("ACCESS_RECORD", KPO, "OC-12345", [siteId]);
    expect((filter as { id: { in: string[] } }).id.in).toContain(recordId);
    expect(await customFieldFilter("ACCESS_RECORD", KRFC, "GODE561231GR8", [siteId])).toBeNull(); // datos personales no se buscan
    const data = await exportPersonData(personId);
    expect(Object.values(data.accesos[0]!.datosAdicionales)).toContain("GODE561231GR8");
  });

  it("el registro cerrado no permite cambiar valores; la anonimización los pone en null", async () => {
    await registerExit(guard, { checkpointId: cpId, recordId, badgeReturned: true, verifiedItemIds: [], exitNotes: null });
    await expect(prisma.accessRecord.update({ where: { id: recordId }, data: { customFields: { [KPO]: "OC-99999" } } })).rejects.toThrow();
    const owner = await ownerClient();
    try {
      const raw = await owner.query(`SELECT "customFields" FROM access_records WHERE id = $1`, [recordId]);
      expect(raw.rows[0].customFields[KPO]).toBe("OC-12345");
    } finally {
      await owner.end();
    }
    await anonymizePerson(personId, { userId: admin.id, reason: "ARCO prueba campos" });
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: recordId } });
    const cf = rec.customFields as Record<string, unknown>;
    expect(cf[KRFC]).toBeNull();
    expect(cf[KPO]).toBe("OC-12345"); // no personal: se conserva
  });
});
