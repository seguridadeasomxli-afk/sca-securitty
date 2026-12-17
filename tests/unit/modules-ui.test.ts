/**
 * Interfaz según la configuración de módulos (C3): navegación y reglas de la cola sin conexión.
 */
import { describe, expect, it } from "vitest";
import { NAV_MODULES, visibleNav } from "@/components/app/nav";
import { offlineActionKey, offlineBlockReason } from "@/lib/offline/rules";
import { MODULE_BY_KEY } from "@/lib/modules/registry";

describe("navegación", () => {
  const perms = new Set(["monitor.view", "visit.preregister", "analytics.view", "blacklist.view"]);

  it("oculta las secciones con el módulo desactivado en todos los sitios", () => {
    const all = visibleNav(perms, new Set(NAV_MODULES)).map((i) => i.href);
    expect(all).toEqual(expect.arrayContaining(["/monitor", "/visitas", "/analitica", "/catalogos/lista-restringida"]));
    const some = visibleNav(perms, new Set(["visits.create"])).map((i) => i.href);
    expect(some).toContain("/visitas");
    expect(some).not.toContain("/monitor");
    expect(some).not.toContain("/analitica");
  });

  it("sin datos de módulos se comporta como antes (solo permisos)", () => {
    expect(visibleNav(perms).map((i) => i.href)).toContain("/monitor");
  });

  it("las claves de la navegación existen en el registro", () => {
    for (const k of NAV_MODULES) expect(MODULE_BY_KEY.has(k), k).toBe(true);
  });
});

describe("cola sin conexión", () => {
  const all = ["offline.queue", "pedestrian.entry.employee", "pedestrian.entry.visitor", "pedestrian.entry.contractor", "pedestrian.entry.supplier", "pedestrian.exit"];

  it("cada tipo de registro exige su acción; las salidas no exigen nada", () => {
    expect(offlineActionKey("employeeEntry", {})).toBe("pedestrian.entry.employee");
    expect(offlineActionKey("externalEntry", { personType: "CONTRACTOR" })).toBe("pedestrian.entry.contractor");
    expect(offlineActionKey("externalEntry", { personType: "OTRO" })).toBe("pedestrian.entry.visitor");
    expect(offlineActionKey("exit", {})).toBeNull();
    expect(offlineActionKey("employeeExit", {})).toBeNull();
  });

  it("no encola acciones desactivadas en la copia local", () => {
    expect(offlineBlockReason("employeeEntry", {}, all)).toBeNull();
    expect(offlineBlockReason("externalEntry", { personType: "SUPPLIER" }, all.filter((k) => k !== "pedestrian.entry.supplier"))).toMatch(/desactivada/);
    expect(offlineBlockReason("exit", {}, all.filter((k) => !k.startsWith("pedestrian.entry")))).toBeNull();
  });

  it("sin cola sin conexión activa no se encola nada; sin copia local decide el servidor", () => {
    expect(offlineBlockReason("exit", {}, all.filter((k) => k !== "offline.queue"))).toMatch(/sin conexión está desactivada/);
    expect(offlineBlockReason("employeeEntry", {}, null)).toBeNull();
  });
});
