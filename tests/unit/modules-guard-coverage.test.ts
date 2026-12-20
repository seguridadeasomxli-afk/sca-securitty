/**
 * Cobertura de guardias de módulos (docs/CONFIGURACION_MODULOS.md §4): toda operación de caseta que
 * escribe valida su acción en la configuración, y toda clave usada existe en el registro.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MODULE_BY_KEY } from "@/lib/modules/registry";
import { PERMISSIONS } from "@/lib/rbac/permissions";

const GUARDED: Record<string, string[]> = {
  "src/lib/access/service.ts": ["registerEmployeeEntry", "registerExternalEntry", "registerExit", "registerEmployeeExit"],
  "src/lib/vehicles/service.ts": ["registerVehicleEntry", "registerVehicleExit", "registerUtilityDeparture", "registerUtilityReturn"],
  "src/lib/cargo/service.ts": ["registerCargoEntry", "dockAction", "registerCargoExit", "updateYardLocation"],
  "src/lib/shift/service.ts": ["addShiftLog", "registerHandover"],
  "src/lib/visits/service.ts": ["createVisit"],
  "src/lib/muster/service.ts": ["startMuster"],
  "src/lib/pension/service.ts": ["registerPensionArrival", "registerPensionLeave", "notifyDockCall", "departPensionToPlant"],
};

function functions(src: string): Map<string, string> {
  const out = new Map<string, string>();
  const parts = src.split(/\nexport async function /);
  for (const p of parts.slice(1)) {
    const name = p.slice(0, p.indexOf("("));
    out.set(name, p);
  }
  return out;
}

describe("guardias de módulos", () => {
  for (const [file, names] of Object.entries(GUARDED)) {
    const fns = functions(readFileSync(file, "utf8"));
    for (const name of names) {
      it(`${name} valida la configuración de módulos`, () => {
        const body = fns.get(name);
        expect(body, `${name} no existe en ${file}`).toBeDefined();
        expect(body).toMatch(/assert(Checkpoint|Site)Actions\(/);
      });
    }
  }

  it("toda operación de caseta con resolveCheckpoint que escribe está en la lista", () => {
    for (const file of Object.keys(GUARDED)) {
      for (const [name, body] of functions(readFileSync(file, "utf8"))) {
        if (!body.includes("resolveCheckpoint(") || !/\$transaction|\.create\(/.test(body)) continue;
        expect(GUARDED[file], `${file}: ${name} escribe sin guardia de módulos`).toContain(name);
      }
    }
  });

  it("las claves literales usadas en las guardias existen en el registro", () => {
    const files = [...Object.keys(GUARDED), "src/lib/analytics/scope.ts", "src/lib/analytics/export-route.ts", "src/lib/monitor/scope.ts", "src/lib/catalogs/definitions.ts"];
    const keys = new Set<string>();
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/"((?:pedestrian|light_vehicle|utility|cargo|visits|badges|blacklist|monitor|analytics|shift|shift_log|offline|audit|pension|dock_calls)(?:\.[a-z_]+)+)"/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(15);
    // Las cadenas que son permisos (p. ej. "shift.handover") no son claves de módulo
    for (const k of keys) if (!(k in PERMISSIONS) || k.split(".").length > 2) expect(MODULE_BY_KEY.has(k), k).toBe(true);
    // Claves dinámicas por tipo de persona y categoría de vehículo
    for (const t of ["employee", "visitor", "contractor", "supplier"]) {
      expect(MODULE_BY_KEY.has(`pedestrian.entry.${t}`)).toBe(true);
      expect(MODULE_BY_KEY.has(`light_vehicle.entry.${t}`)).toBe(true);
    }
  });
});
