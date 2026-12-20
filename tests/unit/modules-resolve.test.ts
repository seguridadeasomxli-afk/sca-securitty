// Herencia de configuración de módulos (docs/CONFIGURACION_MODULOS.md §3.3, D-057).
import { describe, expect, it } from "vitest";
import { MODULE_DEFS, actionsOf, registryProblems, rootModules } from "@/lib/modules/registry";
import {
  canCloseOpen,
  describeBlock,
  inSchedule,
  indexSettings,
  resolveAction,
  resolveAll,
  type ModuleSettingInput,
  type ResolveContext,
} from "@/lib/modules/resolve";

const T0 = new Date("2026-12-01T00:00:00Z");
const ctx = (over: Partial<ResolveContext> = {}): ResolveContext => ({
  organizationId: "org",
  siteId: "mxl",
  checkpointId: "c3",
  roleId: "guard",
  userId: "u1",
  timeZone: "America/Tijuana",
  at: new Date("2026-12-17T18:00:00Z"), // 10:00 en Tijuana, jueves
  ...over,
});
const set = (moduleKey: string, level: ModuleSettingInput["level"], targetId: string, state: ModuleSettingInput["state"], extra: Partial<ModuleSettingInput> = {}): ModuleSettingInput => ({
  moduleKey,
  level,
  targetId,
  state,
  allowCloseOpen: true,
  since: T0,
  ...extra,
});
const resolve = (key: string, settings: ModuleSettingInput[], c = ctx()) => resolveAction(key, indexSettings(settings), c);

describe("registro de módulos", () => {
  it("no tiene claves duplicadas, padres o dependencias inexistentes ni ciclos", () => {
    expect(registryProblems()).toEqual([]);
  });

  it("incluye los módulos mínimos del requerimiento", () => {
    const keys = rootModules().map((m) => m.key);
    for (const k of ["pedestrian", "light_vehicle", "utility", "cargo", "visits", "badges", "blacklist", "monitor", "analytics", "shift", "shift_log"]) {
      expect(keys).toContain(k);
      expect(actionsOf(k).length).toBeGreaterThan(0);
    }
  });

  it("detecta ciclos y dependencias rotas", () => {
    const base = { name: "x", description: "", icon: "", sortOrder: 0, scope: "checkpoint" as const, permissions: [], mandatory: false, defaultEnabled: true, closesOpen: false };
    const bad = [
      { ...base, key: "a", parentKey: null, dependsOn: [] },
      { ...base, key: "a.x", parentKey: "a", dependsOn: ["a.y"] },
      { ...base, key: "a.y", parentKey: "a", dependsOn: ["a.x"] },
      { ...base, key: "a.z", parentKey: "a", dependsOn: ["no.existe"] },
      { ...base, key: "b.q", parentKey: "a", dependsOn: [] },
    ];
    const p = registryProblems(bad).join("\n");
    expect(p).toMatch(/ciclo/);
    expect(p).toMatch(/dependencia inexistente/);
    expect(p).toMatch(/no cuelga/);
  });
});

describe("resolución por niveles", () => {
  it("sin configuración todo está activo como hoy", () => {
    const all = resolveAll([], ctx());
    // Todo lo existente nace activo (D-057); lo nuevo con defaultEnabled: false (patio pensión, D-064) nace apagado
    const offByDefault = MODULE_DEFS.filter((d) => !d.defaultEnabled).map((d) => d.key);
    expect([...all.values()].filter((r) => !r.enabled).map((r) => r.key).sort()).toEqual([...offByDefault].sort());
    expect(all.get("pedestrian.entry.visitor")?.origin).toBe("DEFAULT");
  });

  it("patio pensión y llamadas a andén nacen apagados y se encienden en su caseta / sitio (D-064)", () => {
    for (const k of ["pension.entry", "pension.calls", "pension.exit", "dock_calls.view", "dock_calls.request"]) expect(resolve(k, []).enabled).toBe(false);
    const s = [set("pension.entry", "CHECKPOINT", "c3", "ACTIVE"), set("dock_calls.view", "SITE", "mxl", "ACTIVE"), set("dock_calls.request", "SITE", "mxl", "ACTIVE")];
    expect(resolve("pension.entry", s).enabled).toBe(true);
    expect(resolve("pension.entry", s, ctx({ checkpointId: "c1" })).enabled).toBe(false);
    expect(resolve("dock_calls.request", s).enabled).toBe(true);
    // Sin el monitor (dependencia) no se puede llamar
    expect(resolve("dock_calls.request", [set("dock_calls.request", "SITE", "mxl", "ACTIVE")]).enabled).toBe(false);
  });

  it("Caseta 3 sin acceso peatonal: el módulo apaga todas sus acciones, solo en esa caseta", () => {
    const s = [set("pedestrian", "CHECKPOINT", "c3", "INACTIVE", { reason: "Sin acceso peatonal" })];
    for (const a of actionsOf("pedestrian")) expect(resolve(a.key, s).enabled).toBe(false);
    expect(resolve("pedestrian.entry.visitor", s, ctx({ checkpointId: "c1" })).enabled).toBe(true);
    expect(resolve("cargo.entry", s).enabled).toBe(true);
    const r = resolve("pedestrian.entry.visitor", s);
    expect(r.origin).toBe("CHECKPOINT");
    expect(describeBlock(r)).toMatch(/Acceso peatonal.*desactivado en la caseta.*Sin acceso peatonal/);
  });

  it("un nivel inferior nunca reactiva lo que desactivó uno superior (techo)", () => {
    const s = [set("cargo", "SITE", "mxl", "INACTIVE"), set("cargo", "CHECKPOINT", "c3", "ACTIVE"), set("cargo.entry", "CHECKPOINT", "c3", "ACTIVE")];
    expect(resolve("cargo.entry", s).enabled).toBe(false);
    expect(resolve("cargo.entry", [set("cargo", "ORGANIZATION", "org", "INACTIVE"), set("cargo", "SITE", "mxl", "ACTIVE")]).enabled).toBe(false);
    expect(resolve("cargo.entry", [set("cargo", "PLATFORM", "", "INACTIVE")]).enabled).toBe(false);
  });

  it("desactivar una acción no afecta a sus hermanas", () => {
    const s = [set("pedestrian.entry.visitor", "CHECKPOINT", "c3", "INACTIVE")];
    expect(resolve("pedestrian.entry.visitor", s).enabled).toBe(false);
    expect(resolve("pedestrian.entry.employee", s).enabled).toBe(true);
  });

  it("las acciones obligatorias (CTPAT) no se apagan solas, pero caen con su módulo", () => {
    expect(resolve("cargo.seals", [set("cargo.seals", "CHECKPOINT", "c3", "INACTIVE")]).enabled).toBe(true);
    expect(resolve("cargo.inspection", [set("cargo", "CHECKPOINT", "c3", "INACTIVE")]).enabled).toBe(false);
  });

  it("los módulos obligatorios del sistema no se apagan", () => {
    const s = [set("audit", "PLATFORM", "", "INACTIVE"), set("audit.view", "SITE", "mxl", "INACTIVE"), set("audit", "ROLE", "guard", "INACTIVE")];
    expect(resolve("audit.view", s).enabled).toBe(true);
  });

  it("dependencias: drop & hook requiere la entrada de carga", () => {
    const s = [set("cargo.entry", "CHECKPOINT", "c3", "INACTIVE")];
    const r = resolve("cargo.yard", s);
    expect(r.enabled).toBe(false);
    expect(r.causes.map((c) => c.code)).toContain("dependency");
    expect(describeBlock(r)).toMatch(/requiere «Entrada tracto\/remolque»/);
  });

});

describe("vigencia y horario (hora del sitio)", () => {
  const cargo06a22 = [set("cargo", "CHECKPOINT", "c3", "ACTIVE", { schedule: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "06:00", to: "22:00" }] })];

  it("carga solo de 06:00 a 22:00 en la zona del sitio", () => {
    expect(resolve("cargo.entry", cargo06a22, ctx({ at: new Date("2026-12-17T14:00:00Z") })).enabled).toBe(true); // 06:00 local
    expect(resolve("cargo.entry", cargo06a22, ctx({ at: new Date("2026-12-17T13:59:00Z") })).enabled).toBe(false); // 05:59
    expect(resolve("cargo.entry", cargo06a22, ctx({ at: new Date("2026-12-18T06:00:00Z") })).enabled).toBe(false); // 22:00
    const r = resolve("cargo.entry", cargo06a22, ctx({ at: new Date("2026-12-18T07:00:00Z") }));
    expect(r.causes[0]?.code).toBe("outside_schedule");
  });

  it("franjas que cruzan medianoche y días de la semana", () => {
    const w = [{ days: [5], from: "22:00", to: "06:00" }]; // viernes 22:00 → sábado 06:00
    expect(inSchedule(w, new Date("2026-12-19T06:30:00Z"), "America/Tijuana")).toBe(true); // vie 22:30
    expect(inSchedule(w, new Date("2026-12-19T13:00:00Z"), "America/Tijuana")).toBe(true); // sáb 05:00
    expect(inSchedule(w, new Date("2026-12-19T14:30:00Z"), "America/Tijuana")).toBe(false); // sáb 06:30
    expect(inSchedule(w, new Date("2026-12-18T06:30:00Z"), "America/Tijuana")).toBe(false); // jue 22:30
    expect(inSchedule([{ days: [4], from: "00:00", to: "00:00" }], new Date("2026-12-17T18:00:00Z"), "America/Tijuana")).toBe(true);
  });

  it("la misma hora UTC cae distinto según la zona del sitio", () => {
    const at = new Date("2026-12-17T13:00:00Z"); // 05:00 Tijuana, 07:00 CDMX
    expect(resolve("cargo.entry", cargo06a22, ctx({ at })).enabled).toBe(false);
    expect(resolve("cargo.entry", cargo06a22, ctx({ at, timeZone: "America/Mexico_City" })).enabled).toBe(true);
  });

  it("vigencia: activo con fin apaga al vencer; inactivo temporal deja de aplicar al vencer", () => {
    const until = new Date("2026-12-20T00:00:00Z");
    expect(resolve("cargo.entry", [set("cargo", "SITE", "mxl", "ACTIVE", { validUntil: until })]).enabled).toBe(true);
    expect(resolve("cargo.entry", [set("cargo", "SITE", "mxl", "ACTIVE", { validUntil: until })], ctx({ at: until })).enabled).toBe(false);
    const temp = [set("cargo", "SITE", "mxl", "INACTIVE", { validFrom: new Date("2026-12-24T00:00:00Z"), validUntil: new Date("2026-12-26T00:00:00Z") })];
    expect(resolve("cargo.entry", temp).enabled).toBe(true);
    expect(resolve("cargo.entry", temp, ctx({ at: new Date("2026-12-25T12:00:00Z") })).enabled).toBe(false);
  });
});

describe("rol, usuario y permisos", () => {
  it("el rol solo restringe; el usuario anula la restricción de su rol, nunca la del lugar", () => {
    const role = [set("cargo.exit", "ROLE", "guard", "INACTIVE")];
    expect(resolve("cargo.exit", role).enabled).toBe(false);
    expect(resolve("cargo.exit", [...role, set("cargo.exit", "USER", "u1", "ACTIVE")]).enabled).toBe(true);
    expect(resolve("cargo.exit", [set("cargo", "CHECKPOINT", "c3", "INACTIVE"), set("cargo.exit", "USER", "u1", "ACTIVE")]).enabled).toBe(false);
    expect(resolve("cargo.exit", [set("cargo.exit", "USER", "u1", "INACTIVE")]).enabled).toBe(false);
    expect(resolve("cargo.exit", [set("cargo.exit", "USER", "u1", "INACTIVE")], ctx({ userId: "u2" })).enabled).toBe(true);
  });

  it("resultado final = permiso Y módulo activo", () => {
    const perms = new Set(["access.entry.create"]);
    expect(resolve("pedestrian.entry.visitor", [], ctx({ permissions: perms })).enabled).toBe(true);
    expect(resolve("cargo.entry", [], ctx({ permissions: perms })).causes.map((c) => c.code)).toEqual(["permission"]);
    expect(resolve("pedestrian.entry.visitor", [set("pedestrian", "SITE", "mxl", "INACTIVE")], ctx({ permissions: perms })).enabled).toBe(false);
  });
});

describe("cierre de registros abiertos", () => {
  const off = new Date("2026-12-10T00:00:00Z");
  it("salida permitida para lo abierto antes de desactivar, si se permite", () => {
    const s = [set("pedestrian", "CHECKPOINT", "c3", "INACTIVE", { since: off })];
    const r = resolve("pedestrian.exit", s);
    expect(r.enabled).toBe(false);
    expect(canCloseOpen(r, new Date("2026-12-09T23:00:00Z"))).toBe(true);
    expect(canCloseOpen(r, new Date("2026-12-10T01:00:00Z"))).toBe(false);
    expect(canCloseOpen(resolve("pedestrian.exit", [set("pedestrian", "CHECKPOINT", "c3", "INACTIVE", { since: off, allowCloseOpen: false })]), new Date("2026-12-09T23:00:00Z"))).toBe(false);
  });

  it("solo acciones de cierre; fuera de horario se puede salir", () => {
    const s = [set("cargo", "CHECKPOINT", "c3", "ACTIVE", { schedule: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "06:00", to: "22:00" }] })];
    const late = ctx({ at: new Date("2026-12-18T07:00:00Z") });
    expect(canCloseOpen(resolve("cargo.exit", s, late), new Date("2026-12-18T04:00:00Z"))).toBe(true);
    expect(canCloseOpen(resolve("cargo.entry", s, late), new Date("2026-12-18T04:00:00Z"))).toBe(false);
  });
});
