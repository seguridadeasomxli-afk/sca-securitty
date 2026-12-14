import { describe, expect, it } from "vitest";
import { matchRestricted, type RestrictedRow } from "@/lib/access/rules";
import {
  compareSeals,
  duplicateSeals,
  expectedExitSeals,
  inspectionOutcome,
  isTripOverdue,
  isValidContainerNumber,
  movementRules,
  odometerError,
  pickVehicleRule,
} from "@/lib/vehicles/rules";

describe("compareSeals", () => {
  it("ignora orden, mayúsculas y separadores", () => {
    expect(compareSeals(["AB-1234567", "cd7654321"], ["CD 7654321", "ab1234567"])).toEqual({ matches: true, missing: [], unexpected: [] });
  });
  it("detecta sellos faltantes y no esperados", () => {
    const r = compareSeals(["AB1", "CD2"], ["AB1", "ZZ9"]);
    expect(r.matches).toBe(false);
    expect(r.missing).toEqual(["CD2"]);
    expect(r.unexpected).toEqual(["ZZ9"]);
  });
  it("un sello de más también es discrepancia", () => {
    expect(compareSeals(["AB1"], ["AB1", "CD2"]).matches).toBe(false);
  });
  it("encuentra duplicados en la captura", () => {
    expect(duplicateSeals(["AB-1", "ab1", "CD2"])).toEqual(["ab1"]);
  });
});

describe("expectedExitSeals", () => {
  const base = { movement: "LOAD", loadingSeals: [], entrySeals: [], loadedOnEntry: false, sameTrailer: true, hookedTrailerSeals: null };
  it("carga: valida contra los sellos puestos en andén", () => {
    expect(expectedExitSeals({ ...base, loadingSeals: ["L1", "L2"] })).toEqual(["L1", "L2"]);
  });
  it("descarga: no hay sellos que validar a la salida", () => {
    expect(expectedExitSeals({ ...base, movement: "UNLOAD", loadedOnEntry: true, entrySeals: ["E1"] })).toBeNull();
  });
  it("entra cargada y sale sin descargar: valida los de entrada", () => {
    expect(expectedExitSeals({ ...base, movement: "TRAILER_SWAP", loadedOnEntry: true, entrySeals: ["E1"] })).toEqual(["E1"]);
  });
  it("engancha remolque del patio: valida los sellos con que quedó", () => {
    expect(expectedExitSeals({ ...base, sameTrailer: false, loadingSeals: ["L1"], hookedTrailerSeals: ["Y1"] })).toEqual(["Y1"]);
    expect(expectedExitSeals({ ...base, sameTrailer: false, hookedTrailerSeals: null })).toBeNull();
  });
});

describe("inspectionOutcome", () => {
  const all = Array.from({ length: 17 }, (_, i) => ({ point: i + 1, ok: true }));
  it("aprueba con los 17 puntos bien", () => {
    expect(inspectionOutcome(all)).toEqual({ complete: true, result: "APPROVED", failed: [] });
  });
  it("rechaza si algún punto falla", () => {
    const r = inspectionOutcome(all.map((p) => (p.point === 9 || p.point === 3 ? { ...p, ok: false } : p)));
    expect(r.result).toBe("REJECTED");
    expect(r.failed).toEqual([3, 9]);
  });
  it("incompleta si faltan o se repiten puntos", () => {
    expect(inspectionOutcome(all.slice(1)).complete).toBe(false);
    expect(inspectionOutcome([...all.slice(1), { point: 2, ok: true }]).complete).toBe(false);
  });
});

describe("movimientos", () => {
  it("carga y descarga requieren embarque y andén", () => {
    expect(movementRules("LOAD")).toMatchObject({ requiresShipment: true, usesDock: true, requiresTrailer: false });
    expect(movementRules("UNLOAD")).toMatchObject({ requiresShipment: true, requiresTrailer: true });
    expect(movementRules("YARD_MOVE").requiresShipment).toBe(false);
  });
});

describe("utilitarios", () => {
  it("valida kilometraje", () => {
    expect(odometerError(1000, 1200)).toBeNull();
    expect(odometerError(1000, 900)).toMatch(/menor/);
    expect(odometerError(1000, 9000)).toMatch(/incorrecto/);
  });
  it("detecta regreso vencido", () => {
    const exp = new Date("2026-01-01T10:00:00Z");
    expect(isTripOverdue(exp, new Date("2026-01-01T09:00:00Z"))).toBe(false);
    expect(isTripOverdue(exp, new Date("2026-01-01T11:00:00Z"))).toBe(true);
    expect(isTripOverdue(null, new Date())).toBe(false);
  });
});

describe("pickVehicleRule", () => {
  const rules = [
    { id: "g", siteId: null, vehicleCategory: "TRACTOR", warnMinutes: 300, limitMinutes: 480 },
    { id: "s", siteId: "mxl", vehicleCategory: "TRACTOR", warnMinutes: 100, limitMinutes: 200 },
    { id: "v", siteId: null, vehicleCategory: "VISITOR", warnMinutes: 1, limitMinutes: 2 },
  ];
  it("prefiere la regla del sitio", () => {
    expect(pickVehicleRule(rules, "mxl", "TRACTOR")?.id).toBe("s");
    expect(pickVehicleRule(rules, "tij", "TRACTOR")?.id).toBe("g");
    expect(pickVehicleRule(rules, "tij", "EMPLOYEE")).toBeNull();
  });
});

describe("contenedores ISO 6346", () => {
  it("valida dígito verificador", () => {
    expect(isValidContainerNumber("CSQU3054383")).toBe(true);
    expect(isValidContainerNumber("CSQU 305438-3")).toBe(true);
    expect(isValidContainerNumber("CSQU3054384")).toBe(false);
    expect(isValidContainerNumber("ABC123")).toBe(false);
  });
});

describe("lista restringida por placa", () => {
  const row: RestrictedRow = {
    id: "r1",
    targetType: "VEHICLE",
    siteId: null,
    personId: null,
    companyId: null,
    vehicleId: "veh1",
    fullName: null,
    idNumber: null,
    plate: "BC-12-345",
    rfc: null,
    reason: "Robo reportado",
    level: "BLOCK",
    validFrom: new Date("2020-01-01"),
    validUntil: null,
  };
  it("coincide por placa normalizada o por vehículo", () => {
    expect(matchRestricted([row], { siteId: "s", plate: "bc12345" })[0]?.matchedBy).toBe("placa");
    expect(matchRestricted([row], { siteId: "s", vehicleId: "veh1" })[0]?.matchedBy).toBe("vehículo");
    expect(matchRestricted([row], { siteId: "s", plate: "XYZ999" })).toEqual([]);
    expect(matchRestricted([row], { siteId: "s", fullName: "BC12345" })).toEqual([]);
  });
});
