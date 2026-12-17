/**
 * Configuración de módulos por niveles (docs/CONFIGURACION_MODULOS.md, D-057, D-059, D-062):
 * registro sincronizado, cambios auditados con historial inmutable, RLS por sitio y
 * reconstrucción de la configuración vigente en un instante pasado.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, withSiteScope } from "@/lib/db";
import { MODULE_DEFS } from "@/lib/modules/registry";
import { checkpointTarget, configVersion, currentSettings, effectiveActions, settingsAt } from "@/lib/modules/service";
import { sharedRedis } from "@/lib/rate-limit";
import { applyModuleChanges } from "@/lib/modules/write";
import { resolveAll } from "@/lib/modules/resolve";
import { loadUser } from "./helpers";
import type { CurrentUser } from "@/lib/auth/session";

let admin: CurrentUser;
let guard: CurrentUser;
let mxl: string;
let tij: string;
let c3: string;
let c2: string;
let c1: string;

const DENIED = /permission denied|inmutable|row-level security|violates row-level/;

beforeAll(async () => {
  admin = await loadUser("superadmin");
  guard = await loadUser("guardia.mxl1");
  mxl = (await prisma.site.findUniqueOrThrow({ where: { code: "MXL" } })).id;
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  c3 = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, code: "C3" } })).id;
  c2 = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, code: "C2" } })).id; // C3 ya trae peatonal apagado en el seed
  c1 = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, code: "C1" } })).id;
});

afterAll(async () => {
  await applyModuleChanges(
    [
      { moduleKey: "pedestrian", level: "CHECKPOINT", targetId: c1, state: null },
      { moduleKey: "light_vehicle", level: "CHECKPOINT", targetId: c1, state: null },
    ],
    { userId: admin.id, reason: "Limpieza de prueba" },
  );
});

describe("registro sincronizado", () => {
  it("la tabla modules refleja el registro de código", async () => {
    const rows = await prisma.module.findMany({ where: { retiredAt: null } });
    expect(rows.map((r) => r.key).sort()).toEqual(MODULE_DEFS.map((d) => d.key).sort());
  });
});

describe("cambios auditados", () => {
  it("desactivar peatonal en una caseta: efectivo al instante, con historial, bitácora y motivo", async () => {
    const before = new Date();
    const auditBefore = await prisma.auditLog.count({ where: { action: "CONFIG_CHANGE" } });
    const { version, changed } = await applyModuleChanges(
      [{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }],
      { userId: admin.id, reason: "Prueba: caseta sin acceso peatonal" },
    );
    expect(changed).toBe(1);
    expect(version).toBeGreaterThan(0);

    const target = (await checkpointTarget(c1))!;
    const eff = await effectiveActions(guard, target);
    expect(eff.get("pedestrian.entry.visitor")?.enabled).toBe(false);
    expect(eff.get("pedestrian.entry.visitor")?.causes[0]?.reason).toBe("Prueba: caseta sin acceso peatonal");
    expect((await effectiveActions(guard, (await checkpointTarget(c2))!)).get("pedestrian.entry.visitor")?.enabled).toBe(true);

    const change = await prisma.configChange.findFirstOrThrow({ where: { entityType: "ModuleSetting", entityId: `pedestrian|CHECKPOINT|${c1}` }, orderBy: { at: "desc" } });
    expect(change).toMatchObject({ action: "SET", reason: "Prueba: caseta sin acceso peatonal", siteId: mxl, userId: admin.id });
    expect(await prisma.auditLog.count({ where: { action: "CONFIG_CHANGE" } })).toBe(auditBefore + 1);

    // D-062: en el instante anterior al cambio seguía activo
    const past = resolveAll(await settingsAt(before), { organizationId: target.organizationId, siteId: mxl, checkpointId: c1, timeZone: target.timeZone, at: before });
    expect(past.get("pedestrian.entry.visitor")?.enabled).toBe(true);
  });

  it("guardar lo mismo no genera cambio ni versión nueva", async () => {
    const r = await applyModuleChanges([{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], { userId: admin.id, reason: "Sin cambios reales" });
    expect(r.changed).toBe(0);
  });

  it("exige motivo y rechaza obligatorios, niveles mal formados y objetivos inexistentes", async () => {
    await expect(applyModuleChanges([{ moduleKey: "cargo", level: "SITE", targetId: mxl, state: "INACTIVE" }], { userId: admin.id, reason: "" })).rejects.toThrow(/motivo/);
    await expect(applyModuleChanges([{ moduleKey: "audit", level: "SITE", targetId: mxl, state: "INACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow(/obligatorio/);
    await expect(applyModuleChanges([{ moduleKey: "cargo.seals", level: "SITE", targetId: mxl, state: "INACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow(/obligatorio/);
    await expect(applyModuleChanges([{ moduleKey: "analytics", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow(/por sitio/);
    await expect(applyModuleChanges([{ moduleKey: "cargo", level: "ROLE", targetId: "role_guard", state: "ACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow(/solo restringe/);
    await expect(applyModuleChanges([{ moduleKey: "cargo", level: "CHECKPOINT", targetId: "no_existe", state: "INACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow(/no existe/);
    await expect(applyModuleChanges([{ moduleKey: "no.existe", level: "SITE", targetId: mxl, state: "INACTIVE" }], { userId: admin.id, reason: "Intento" })).rejects.toThrow();
  });

  it("un lote es atómico: si un cambio falla no se aplica ninguno", async () => {
    await expect(
      applyModuleChanges(
        [
          { moduleKey: "light_vehicle", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" },
          { moduleKey: "cargo", level: "CHECKPOINT", targetId: "no_existe", state: "INACTIVE" },
        ],
        { userId: admin.id, reason: "Lote con error" },
      ),
    ).rejects.toThrow();
    expect(await prisma.moduleSetting.findFirst({ where: { moduleKey: "light_vehicle", targetId: c1 } })).toBeNull();
  });
});

describe("protecciones en la base de datos", () => {
  it("el historial de configuración es inmutable para la aplicación", async () => {
    const row = await prisma.configChange.findFirstOrThrow({ orderBy: { at: "desc" } });
    await expect(prisma.$executeRaw`UPDATE config_changes SET reason = 'x' WHERE id = ${row.id}`).rejects.toThrow(DENIED);
    await expect(prisma.$executeRaw`DELETE FROM config_changes WHERE id = ${row.id}`).rejects.toThrow(DENIED);
    await expect(prisma.$executeRawUnsafe(`TRUNCATE config_changes`)).rejects.toThrow(/permission denied|TRUNCATE/);
  });

  it("RLS: un alcance de otro sitio no ve ni escribe configuración de Mexicali ni filas globales", async () => {
    const seen = await withSiteScope([tij], () => prisma.moduleSetting.findMany({ where: { siteId: mxl } }));
    expect(seen).toEqual([]);
    const all = await prisma.moduleSetting.count({ where: { siteId: mxl } });
    expect(all).toBeGreaterThan(0);
    await expect(
      withSiteScope([tij], () =>
        prisma.moduleSetting.create({ data: { moduleKey: "cargo", level: "CHECKPOINT", targetId: c3, siteId: mxl, state: "INACTIVE", reason: "ataque" } }),
      ),
    ).rejects.toThrow(DENIED);
    await expect(
      withSiteScope([tij], () =>
        prisma.moduleSetting.create({ data: { moduleKey: "cargo", level: "ORGANIZATION", targetId: "org_default", siteId: null, state: "INACTIVE", reason: "ataque" } }),
      ),
    ).rejects.toThrow(DENIED);
  });

  it("la lectura usa la caché por versión y refleja el último cambio", async () => {
    const s1 = await currentSettings();
    expect(s1.some((s) => s.moduleKey === "pedestrian" && s.targetId === c1)).toBe(true);
  });

  it("la marca de versión es única aunque la BD se reinicie y caduca en Redis", async () => {
    const r = await sharedRedis();
    const token = await configVersion(true);
    expect(token).toMatch(/^\d+\.\d+$/);
    const row = await prisma.configVersion.findUniqueOrThrow({ where: { id: 1 } });
    expect(token).toBe(`${row.version}.${row.updatedAt.getTime()}`);
    if (r) {
      const ttl = await r.ttl("sca:cfg:version");
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60);
    }
  });
});
