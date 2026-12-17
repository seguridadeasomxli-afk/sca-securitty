import "./helpers";
/**
 * Constructor de catálogos (C6): solo el superadministrador crea catálogos y campos; seguridad
 * administra valores de sus sitios; claves y tipos protegidos; jerarquía; valores de sistema
 * protegidos también en la BD; baja solo lógica; RLS; expresiones regulares sin ReDoS.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma, withSiteScope } from "@/lib/db";
import { customOptions, saveCustomCatalog, saveCustomField, saveCustomValue, systemOptions } from "@/lib/custom-catalogs/service";
import { dataSchema, safePattern } from "@/lib/custom-catalogs/schema";
import { SEAL_TYPE } from "@/lib/labels";
import { loadUser } from "./helpers";

let admin: CurrentUser;
let sec: CurrentUser;
let secMxl: CurrentUser;
let mxl: string;
let tij: string;
const suffix = Date.now().toString(36).slice(-5);
const K = `prueba_${suffix}`;
const KP = `cliente_${suffix}`;

beforeAll(async () => {
  admin = await loadUser("superadmin");
  sec = await loadUser("seguridad");
  mxl = (await prisma.site.findUniqueOrThrow({ where: { code: "MXL" } })).id;
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  secMxl = { ...sec, siteIds: [mxl] };
});

afterAll(async () => {
  await prisma.customCatalog.updateMany({ where: { key: { in: [K, KP] } }, data: { active: false } });
});

describe("constructor", () => {
  it("solo config.build crea catálogos y campos", async () => {
    await expect(saveCustomCatalog(sec, { key: "no_permitido", name: "No permitido" })).rejects.toThrow();
    expect(await prisma.customCatalog.count({ where: { key: "no_permitido" } })).toBe(0);
    const parent = await saveCustomCatalog(admin, { key: KP, name: "Clientes de prueba", scope: "GLOBAL" });
    const c = await saveCustomCatalog(admin, { key: K, name: "Andenes del cliente (prueba)", scope: "SITE", parentCatalogId: parent.id });
    expect(c.key).toBe(K);
    await expect(saveCustomField(sec, K, { key: "capacidad", label: "Capacidad (t)", type: "NUMBER" })).rejects.toThrow();
    await saveCustomField(admin, K, { key: "capacidad", label: "Capacidad (t)", type: "NUMBER", required: true, validation: { min: 1, max: 80 } });
    await saveCustomField(admin, K, { key: "refrigerado", label: "Refrigerado", type: "BOOLEAN" });
    const v = (await prisma.customCatalog.findUniqueOrThrow({ where: { key: K } })).schemaVersion;
    expect(v).toBe(3); // cada campo sube la versión del esquema
  });

  it("la clave del catálogo no cambia y la jerarquía no es circular", async () => {
    const c = await prisma.customCatalog.findUniqueOrThrow({ where: { key: K } });
    await expect(saveCustomCatalog(admin, { id: c.id, key: "otra_clave", name: c.name, scope: "SITE", parentCatalogId: c.parentCatalogId })).rejects.toThrow(/clave/);
    const p = await prisma.customCatalog.findUniqueOrThrow({ where: { key: KP } });
    await expect(saveCustomCatalog(admin, { id: p.id, key: KP, name: p.name, parentCatalogId: c.id })).rejects.toThrow(/circular/);
  });

  it("expresiones peligrosas se rechazan", () => {
    expect(safePattern("^[A-Z]{2}\\d{3}$")).toBe(true);
    expect(safePattern("(a+)+$")).toBe(false);
    expect(safePattern("(.*){1,50}x")).toBe(false);
    expect(() => dataSchema([{ key: "x", label: "X", type: "TEXT", required: true, validation: { pattern: "^[A-Z]{2}$" } }]).parse({ x: "abc" })).toThrow();
  });
});

describe("valores", () => {
  it("jerarquía, validación con el esquema y alcance por sitio", async () => {
    const parent = await saveCustomValue(admin, KP, null, { code: "ACME", label: "Acme Logística", sortOrder: 10, active: true, data: {} });
    // seguridad de MXL: no crea valores globales (catálogo GLOBAL) ni de otro sitio
    await expect(saveCustomValue(secMxl, KP, null, { code: "OTRO", label: "Otro", data: {} })).rejects.toThrow(/organización/);
    await expect(saveCustomValue(secMxl, K, null, { code: "A1", label: "Andén 1", siteId: tij, parentValueId: parent.id, data: { capacidad: 20 } })).rejects.toThrow(/sitio/);
    // validación de campos y padre obligatorio
    await expect(saveCustomValue(secMxl, K, null, { code: "A1", label: "Andén 1", siteId: mxl, parentValueId: parent.id, data: { capacidad: 200 } })).rejects.toThrow();
    await expect(saveCustomValue(secMxl, K, null, { code: "A1", label: "Andén 1", siteId: mxl, data: { capacidad: 20 } })).rejects.toThrow(/padre/);
    const v = await saveCustomValue(secMxl, K, null, { code: "A1", label: "Andén 1", siteId: mxl, parentValueId: parent.id, data: { capacidad: "20", refrigerado: true } });
    expect(v.data).toEqual({ capacidad: 20, refrigerado: true });
    expect((await customOptions(K, mxl)).map((o) => o.value)).toEqual(["A1"]);
    expect(await customOptions(K, tij)).toEqual([]);
    expect(await prisma.customCatalogValue.count({ where: { catalog: { key: K }, siteId: tij } })).toBe(0);
  });

  it("con valores capturados, el tipo y la clave del campo no cambian", async () => {
    const f = await prisma.customCatalogField.findFirstOrThrow({ where: { catalog: { key: K }, key: "capacidad" } });
    await expect(saveCustomField(admin, K, { id: f.id, key: "capacidad", label: "Capacidad", type: "TEXT" })).rejects.toThrow(/tipo/);
    await expect(saveCustomField(admin, K, { key: "nuevo_obl", label: "Nuevo obligatorio", type: "TEXT", required: true })).rejects.toThrow(/obligatorio/);
  });

  it("RLS: con alcance de TIJ no se ven ni escriben valores de MXL", async () => {
    const rows = await withSiteScope([tij], () => prisma.customCatalogValue.findMany({ where: { catalog: { key: K } } }));
    expect(rows).toHaveLength(0);
    const cat = await prisma.customCatalog.findUniqueOrThrow({ where: { key: K } });
    await expect(withSiteScope([tij], () => prisma.customCatalogValue.create({ data: { catalogId: cat.id, code: "X9", label: "X", siteId: mxl } }))).rejects.toThrow(/row-level security|violates/);
  });
});

describe("catálogos de sistema (enums de clasificación)", () => {
  it("existen, ordenan y filtran las opciones; su código no cambia ni se borran (también en la BD)", async () => {
    const seal = await prisma.customCatalog.findUniqueOrThrow({ where: { key: "tipo_sello" } });
    expect(seal.system).toBe(true);
    const el = await prisma.customCatalogValue.findFirstOrThrow({ where: { catalogId: seal.id, systemCode: "ELECTRONIC" } });
    await expect(saveCustomValue(admin, "tipo_sello", el.id, { code: "ELEC", label: el.label, data: {} })).rejects.toThrow(/código/);
    await saveCustomValue(admin, "tipo_sello", el.id, { code: "ELECTRONIC", label: "Electrónico (GPS)", sortOrder: 1, active: false, data: {} });
    const opts = await systemOptions("tipo_sello", SEAL_TYPE);
    expect(opts.some((o) => o.value === "ELECTRONIC")).toBe(false);
    await saveCustomValue(admin, "tipo_sello", el.id, { code: "ELECTRONIC", label: "Electrónico (GPS)", sortOrder: 1, active: true, data: {} });
    expect((await systemOptions("tipo_sello", SEAL_TYPE))[0]).toEqual({ value: "ELECTRONIC", label: "Electrónico (GPS)" });
    await expect(prisma.customCatalogValue.update({ where: { id: el.id }, data: { code: "HACK" } })).rejects.toThrow(/protegido/);
    await expect(prisma.customCatalogValue.delete({ where: { id: el.id } })).rejects.toThrow(/lógica/);
    await prisma.customCatalogValue.update({ where: { id: el.id }, data: { label: SEAL_TYPE.ELECTRONIC!, sortOrder: 40 } });
  });
});
