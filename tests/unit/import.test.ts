import { describe, expect, it } from "vitest";
import { parseEmployeeRows } from "@/lib/import/employees";

const lookups = { sites: new Map([["MXL", "site_mxl"]]), accessLevels: new Map([["general oficinas", "al_office"]]) };
const row = (over: Partial<Record<number, unknown>> = {}) => {
  const base: unknown[] = ["mxl-0001", "Ana López Pérez", "Analista", "Logística", "mxl", "QR-1", "General oficinas", "ana@demo.mx", "6861234567", "Activo"];
  Object.entries(over).forEach(([i, v]) => (base[Number(i)] = v));
  return base;
};

describe("importación de empleados", () => {
  it("acepta filas válidas y normaliza", () => {
    const { valid, errors } = parseEmployeeRows([row()], lookups);
    expect(errors).toEqual([]);
    expect(valid[0]).toMatchObject({ row: 2, employeeNumber: "MXL-0001", siteId: "site_mxl", accessLevelId: "al_office", status: "ACTIVE" });
  });

  it("reporta errores con el número de fila de Excel", () => {
    const { valid, errors } = parseEmployeeRows([row(), row({ 0: "MXL-0002", 4: "XXX", 5: "QR-2" }), row({ 0: "MXL-0003", 5: "QR-3", 9: "Vacaciones" })], lookups);
    expect(valid).toHaveLength(1);
    expect(errors).toEqual([
      { row: 3, message: expect.stringContaining("XXX") },
      { row: 4, message: expect.stringContaining("Estatus") },
    ]);
  });

  it("detecta duplicados dentro del archivo", () => {
    const { errors } = parseEmployeeRows([row(), row({ 5: "QR-9" }), row({ 0: "MXL-0005" })], lookups);
    expect(errors.map((e) => e.row)).toEqual([3, 4]);
    expect(errors[0]!.message).toMatch(/Número de empleado repetido/);
    expect(errors[1]!.message).toMatch(/gafete repetido/);
  });

  it("ignora filas vacías y lee celdas de fórmulas", () => {
    const { valid, errors } = parseEmployeeRows([["", "", "", "", "", "", "", "", "", ""], row({ 1: { result: "Nombre Por Fórmula" }, 9: "baja" })], lookups);
    expect(errors).toEqual([]);
    expect(valid[0]).toMatchObject({ fullName: "Nombre Por Fórmula", status: "TERMINATED", row: 3 });
  });
});
