import { describe, expect, it } from "vitest";
import { customFieldsSchema, keyProblem, resolveFields, type BindingLite, type DefinitionLite } from "@/lib/custom-fields/rules";

const def = (over: Partial<DefinitionLite> = {}): DefinitionLite => ({ id: "d1", key: "orden_compra", label: "Orden de compra", type: "TEXT", validation: null, listCatalogKey: null, personalData: false, appliesTo: [], help: "", version: 1, active: true, ...over });
const place = { organizationId: "org", siteId: "s1", checkpointId: "c1" };
const b = (over: Partial<BindingLite>): BindingLite => ({ definitionId: "d1", level: "SITE", targetId: "s1", state: "ACTIVE", required: false, sortOrder: 0, ...over });

describe("campos personalizados: reglas puras", () => {
  it("claves válidas, reservadas y fijas", () => {
    expect(keyProblem("ACCESS_RECORD", "orden_compra")).toBeNull();
    expect(keyProblem("ACCESS_RECORD", "Orden")).toMatch(/minúsculas/);
    expect(keyProblem("ACCESS_RECORD", "constructor")).toMatch(/reservada/);
    expect(keyProblem("ACCESS_RECORD", "full_name")).toMatch(/fijo/);
    expect(keyProblem("CARGO_ACCESS", "seals")).toMatch(/fijo/);
  });

  it("sin vinculación no se pide; activo en el sitio se hereda a la caseta", () => {
    expect(resolveFields([def()], [], place)).toHaveLength(0);
    expect(resolveFields([def()], [b({})], place)).toHaveLength(1);
    expect(resolveFields([def()], [b({ targetId: "otro" })], place)).toHaveLength(0);
  });

  it("lo inactivo arriba no se reactiva abajo; obligatorio si algún nivel lo exige", () => {
    expect(resolveFields([def()], [b({ level: "ORGANIZATION", targetId: "org", state: "INACTIVE" }), b({ level: "CHECKPOINT", targetId: "c1" })], place)).toHaveLength(0);
    const [f] = resolveFields([def()], [b({ required: true }), b({ level: "CHECKPOINT", targetId: "c1", sortOrder: 5 })], place);
    expect(f?.required).toBe(true);
    expect(f?.sortOrder).toBe(5);
  });

  it("aplica solo a los tipos indicados y omite campos de baja", () => {
    const d = def({ appliesTo: ["SUPPLIER"] });
    expect(resolveFields([d], [b({})], place, "SUPPLIER")).toHaveLength(1);
    expect(resolveFields([d], [b({})], place, "VISITOR")).toHaveLength(0);
    expect(resolveFields([def({ active: false })], [b({})], place)).toHaveLength(0);
  });

  it("esquema: obligatorio, lista, número y modo sin conexión", () => {
    const fields = resolveFields([def(), def({ id: "d2", key: "andén", type: "LIST", listCatalogKey: "andenes" }), def({ id: "d3", key: "peso", type: "NUMBER", validation: { min: 1, max: 80 } })], [b({ required: true }), b({ definitionId: "d2" }), b({ definitionId: "d3" })], place);
    const s = customFieldsSchema(fields, { andenes: ["A1", "A2"] });
    expect(s.safeParse({}).success).toBe(false);
    expect(s.safeParse({ orden_compra: "OC-1", "andén": "A9" }).success).toBe(false);
    expect(s.safeParse({ orden_compra: "OC-1", peso: "90" }).success).toBe(false);
    expect(s.safeParse({ orden_compra: "OC-1", "andén": "A1", peso: "20" }).success).toBe(true);
    expect(customFieldsSchema(fields, { andenes: ["A1"] }, { lenient: true }).safeParse({}).success).toBe(true);
  });
});
