import { describe, expect, it } from "vitest";
import { CATALOGS, getCatalog } from "@/lib/catalogs/definitions";
import { recordToFormValues, expiryState, getPath } from "@/lib/catalogs/present";
import { buildCatalogSchema, fieldErrors, formDataToObject } from "@/lib/catalogs/schema";
import { isPermissionKey } from "@/lib/rbac/permissions";

const parse = (key: string, raw: Record<string, unknown>) => buildCatalogSchema(getCatalog(key)!.fields).safeParse(raw);

describe("definiciones de catálogos", () => {
  it("tienen claves únicas, permisos válidos y columnas", () => {
    const keys = CATALOGS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const c of CATALOGS) {
      expect(isPermissionKey(c.viewPermission)).toBe(true);
      expect(isPermissionKey(c.managePermission)).toBe(true);
      expect(c.columns.length).toBeGreaterThan(0);
      expect(new Set(c.fields.map((f) => f.name)).size).toBe(c.fields.length);
    }
  });

  it("cubre los catálogos del requerimiento", () => {
    for (const key of ["sitios", "casetas", "zonas", "empresas", "empleados", "personas", "choferes", "vehiculos", "remolques", "tipos-identificacion", "niveles-acceso", "gafetes", "motivos-visita", "tipos-movimiento", "tipos-operacion", "lista-restringida", "documentos"]) {
      expect(getCatalog(key), key).toBeDefined();
    }
  });
});

describe("validación generada (Zod)", () => {
  it("empresas: normaliza RFC a mayúsculas y valida formato", () => {
    const ok = parse("empresas", { legalName: "Fletes Demo S.A. de C.V.", rfc: "fde990101ab1", type: "CARRIER", status: "ACTIVE" });
    expect(ok.success).toBe(true);
    expect(ok.success && ok.data.rfc).toBe("FDE990101AB1");
    const bad = parse("empresas", { legalName: "X S.A.", rfc: "123", type: "CARRIER", status: "ACTIVE" });
    expect(bad.success).toBe(false);
    expect(!bad.success && fieldErrors(bad.error).rfc).toMatch(/RFC/);
  });

  it("marca obligatorios vacíos", () => {
    const r = parse("empresas", { legalName: "", rfc: "", type: "", status: "ACTIVE" });
    expect(r.success).toBe(false);
    const errors = !r.success ? fieldErrors(r.error) : {};
    expect(errors.legalName).toBe("Campo obligatorio");
    expect(errors.type).toBe("Campo obligatorio");
  });

  it("rechaza opciones fuera del catálogo", () => {
    expect(parse("empresas", { legalName: "X S.A.", rfc: "FDE990101AB1", type: "HACKER", status: "ACTIVE" }).success).toBe(false);
  });

  it("remolques: valida dígito verificador del contenedor", () => {
    expect(parse("remolques", { economicNumber: "tc1001", type: "CONTAINER_40", containerNumber: "CSQU3054383" }).success).toBe(true);
    expect(parse("remolques", { economicNumber: "TC1001", type: "CONTAINER_40", containerNumber: "CSQU3054380" }).success).toBe(false);
  });

  it("fechas sin hora se guardan a mediodía UTC", () => {
    const r = parse("choferes", { fullName: "Juan Pérez", licenseNumber: "abc1234567", licenseType: "E", licenseExpiresAt: "2027-01-15" });
    expect(r.success).toBe(true);
    expect(r.success && (r.data.licenseExpiresAt as Date).toISOString()).toBe("2027-01-15T12:00:00.000Z");
  });

  it("niveles de acceso: multiselect y booleanos desde FormData", () => {
    const def = getCatalog("niveles-acceso")!;
    const fd = new FormData();
    fd.set("name", "Prueba");
    fd.set("badgeColor", "#112233");
    fd.append("allowedZoneTypes", "PATIO");
    fd.append("allowedZoneTypes", "DOCKS");
    fd.set("requiresEscort", "on");
    const r = buildCatalogSchema(def.fields).safeParse(formDataToObject(fd, def.fields));
    expect(r.success).toBe(true);
    expect(r.success && r.data).toMatchObject({ allowedZoneTypes: ["PATIO", "DOCKS"], requiresEscort: true, active: false });
  });

  it("sobreestancia: el aviso debe ser menor al límite y aplicar a persona o vehículo", () => {
    const def = getCatalog("sobreestancia")!;
    const values = (raw: Record<string, unknown>) => buildCatalogSchema(def.fields).parse(raw);
    expect(def.crossValidate!(values({ personType: "VISITOR", warnMinutes: "240", limitMinutes: "180" }))).toHaveProperty("warnMinutes");
    expect(def.crossValidate!(values({ warnMinutes: "10", limitMinutes: "20" }))).toHaveProperty("personType");
    expect(def.crossValidate!(values({ personType: "VISITOR", warnMinutes: "180", limitMinutes: "240" }))).toBeNull();
  });

  it("lista restringida: exige el identificador según el tipo", () => {
    const def = getCatalog("lista-restringida")!;
    const v = buildCatalogSchema(def.fields).parse({ targetType: "VEHICLE", level: "BLOCK", reason: "Prueba", validFrom: "2026-01-01" });
    expect(def.crossValidate!(v)).toHaveProperty("plate");
  });
});

describe("presentación", () => {
  it("convierte registros a valores de formulario", () => {
    const def = getCatalog("niveles-acceso")!;
    const v = recordToFormValues(def.fields, { name: "N", badgeColor: "#000000", allowedZoneTypes: ["PATIO"], requiresEscort: true, description: null, active: true });
    expect(v).toMatchObject({ name: "N", allowedZoneTypes: ["PATIO"], requiresEscort: true, description: "" });
  });

  it("estado de vigencia", () => {
    const now = new Date("2026-12-14T00:00:00Z");
    expect(expiryState(new Date("2026-12-01T12:00:00Z"), now)).toBe("expired");
    expect(expiryState(new Date("2026-12-30T12:00:00Z"), now)).toBe("soon");
    expect(expiryState(new Date("2027-06-30T12:00:00Z"), now)).toBe("ok");
  });

  it("lee rutas anidadas", () => {
    expect(getPath({ a: { b: { c: 1 } } }, "a.b.c")).toBe(1);
    expect(getPath({ a: null }, "a.b")).toBeUndefined();
  });
});
