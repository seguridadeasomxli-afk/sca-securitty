import "./helpers";
/**
 * Administración de la configuración de módulos (C4): alcance del Responsable de Seguridad,
 * niveles de organización, doble aprobación sin auto-aprobación, reversión, plantillas y copia.
 * Cada intento denegado deja la BD sin cambios (D-S29).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { assertCanManage, configHistory, copyChanges, needsApproval, reviewRequest, revertChange, saveModuleChanges, templateChanges } from "@/lib/modules/admin";
import { applyModuleChanges } from "@/lib/modules/write";
import { configReport } from "@/lib/modules/report";
import { SYSTEM_TEMPLATES } from "@/lib/modules/templates";
import { loadUser } from "./helpers";

let admin: CurrentUser;
let sec: CurrentUser; // seguridad (SECURITY_MANAGER, por sitios)
let secMxl: CurrentUser; // seguridad acotado a MXL
let sup: CurrentUser; // supervisor.mxl: sin config.manage
let auditor: CurrentUser;
let mxl: string;
let tij: string;
let c1: string;
let c2: string;
let tijCp: string;

const owned = async (targetId: string) => prisma.moduleSetting.count({ where: { targetId } });
const setDual = (v: "si" | "no") =>
  prisma.systemSetting.upsert({ where: { key: "config.dualApproval" }, create: { key: "config.dualApproval", value: v }, update: { value: v } });

beforeAll(async () => {
  admin = await loadUser("superadmin");
  sec = await loadUser("seguridad");
  sup = await loadUser("supervisor.mxl");
  auditor = await loadUser("auditor");
  mxl = (await prisma.site.findUniqueOrThrow({ where: { code: "MXL" } })).id;
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  c1 = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, code: "C1" } })).id;
  c2 = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, code: "C2" } })).id;
  tijCp = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: tij } })).id;
  secMxl = { ...sec, siteIds: [mxl] };
});

afterAll(async () => {
  await setDual("no");
  await prisma.configChangeRequest.updateMany({ where: { status: "PENDING" }, data: { status: "REJECTED" } });
  const rows = await prisma.moduleSetting.findMany({ where: { level: "CHECKPOINT", targetId: { in: [c1, c2, tijCp] } } });
  if (rows.length) await applyModuleChanges(rows.map((r) => ({ moduleKey: r.moduleKey, level: "CHECKPOINT" as const, targetId: r.targetId, state: null })), { userId: admin.id, reason: "Limpieza de prueba" });
});

describe("permisos y alcance", () => {
  it("roles: superadmin construye; seguridad administra y aprueba sin construir; auditor solo consulta; supervisor nada", () => {
    expect(["config.view", "config.manage", "config.build", "config.approve"].every((p) => admin.permissions.has(p as never))).toBe(true);
    expect(sec.permissions.has("config.manage")).toBe(true);
    expect(sec.permissions.has("config.approve")).toBe(true);
    expect(sec.permissions.has("config.build")).toBe(false);
    expect(auditor.permissions.has("config.view")).toBe(true);
    expect(auditor.permissions.has("config.manage")).toBe(false);
    expect(sup.permissions.has("config.manage")).toBe(false);
  });

  it("seguridad no toca niveles de organización, rol ni usuario", async () => {
    const org = (await prisma.organization.findFirstOrThrow()).id;
    for (const [level, id] of [["PLATFORM", ""], ["ORGANIZATION", org], ["ROLE", sup.roleId], ["USER", sup.id]] as const) {
      await expect(assertCanManage(sec, level, id)).rejects.toThrow(/organización/);
    }
    const before = await prisma.moduleSetting.count();
    await expect(saveModuleChanges(sec, [{ moduleKey: "cargo", level: "ORGANIZATION", targetId: org, state: "INACTIVE" }], "Intento fuera de alcance")).rejects.toThrow();
    expect(await prisma.moduleSetting.count()).toBe(before);
  });

  it("IDOR: seguridad de MXL no cambia una caseta ni el sitio de TIJ (BD sin cambios)", async () => {
    const before = await owned(tijCp);
    await expect(saveModuleChanges(secMxl, [{ moduleKey: "cargo", level: "CHECKPOINT", targetId: tijCp, state: "INACTIVE" }], "Intento a otro sitio")).rejects.toThrow(/sitio/);
    await expect(saveModuleChanges(secMxl, [{ moduleKey: "cargo", level: "SITE", targetId: tij, state: "INACTIVE" }], "Intento a otro sitio")).rejects.toThrow(/sitio/);
    expect(await owned(tijCp)).toBe(before);
    expect(await owned(tij)).toBe(0);
  });

  it("sin config.manage no se guarda nada; un objetivo inexistente se rechaza", async () => {
    await expect(saveModuleChanges(sup, [{ moduleKey: "cargo", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], "Sin permiso")).rejects.toThrow();
    await expect(assertCanManage(sec, "CHECKPOINT", "no_existe")).rejects.toThrow(/no existe/);
    expect(await owned(c1)).toBe(0);
  });

  it("el motivo es obligatorio", async () => {
    await expect(saveModuleChanges(secMxl, [{ moduleKey: "cargo", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], "")).rejects.toThrow();
    expect(await owned(c1)).toBe(0);
  });

  it("el historial y el reporte solo muestran los sitios del usuario", async () => {
    await saveModuleChanges(sec, [{ moduleKey: "utility", level: "CHECKPOINT", targetId: tijCp, state: "INACTIVE" }], "Prueba de alcance del historial");
    const h = await configHistory(secMxl);
    expect(h.some((r) => r.targetId === tijCp)).toBe(false);
    expect((await configHistory(sec)).some((r) => r.targetId === tijCp)).toBe(true);
    const rep = await configReport(secMxl);
    const mxlCps = await prisma.checkpoint.count({ where: { siteId: mxl, deletedAt: null } });
    expect(rep.checkpoints).toHaveLength(mxlCps);
    expect(rep.settings.some((s) => s.target.includes("TIJ"))).toBe(false);
  });
});

describe("doble aprobación (D-061)", () => {
  it("con el ajuste activo, desactivar queda pendiente; quien pidió no aprueba; otro sí y se aplica", async () => {
    await setDual("si");
    expect(await needsApproval([{ moduleKey: "cargo", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }])).toBe(true);
    expect(await needsApproval([{ moduleKey: "cargo", level: "CHECKPOINT", targetId: c1, state: "ACTIVE" }])).toBe(false);
    const r = await saveModuleChanges(sec, [{ moduleKey: "cargo", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], "Caseta sin carga por remodelación");
    expect(r.applied).toBe(false);
    expect(await owned(c1)).toBe(0);
    const id = (r as { requestId: string }).requestId;
    await expect(reviewRequest(sec, id, true, null)).rejects.toThrow(/propia/);
    await expect(reviewRequest(sup, id, true, null)).rejects.toThrow();
    await expect(reviewRequest({ ...admin, siteIds: [tij] }, id, true, null)).rejects.toThrow(/sitio/);
    expect((await prisma.configChangeRequest.findUniqueOrThrow({ where: { id } })).status).toBe("PENDING");
    await reviewRequest(admin, id, true, "Visto bueno");
    expect((await prisma.configChangeRequest.findUniqueOrThrow({ where: { id } })).status).toBe("APPLIED");
    const s = await prisma.moduleSetting.findFirstOrThrow({ where: { targetId: c1, moduleKey: "cargo" } });
    expect(s.state).toBe("INACTIVE");
    // Revisarla otra vez no hace nada
    await expect(reviewRequest(admin, id, false, null)).rejects.toThrow(/ya fue revisada/);
    await setDual("no");
  });

  it("rechazar no aplica nada", async () => {
    await setDual("si");
    const r = await saveModuleChanges(sec, [{ moduleKey: "utility", level: "CHECKPOINT", targetId: c2, state: "INACTIVE" }], "Sin utilitarios en C2");
    await reviewRequest(admin, (r as { requestId: string }).requestId, false, "No procede");
    expect(await prisma.moduleSetting.count({ where: { targetId: c2, moduleKey: "utility" } })).toBe(0);
    await setDual("no");
  });
});

describe("reversión, plantillas y copia", () => {
  it("revertir deja el estado anterior y queda en el historial", async () => {
    await saveModuleChanges(sec, [{ moduleKey: "light_vehicle", level: "CHECKPOINT", targetId: c2, state: "INACTIVE" }], "Sin vehículos ligeros en C2");
    const last = (await configHistory(sec, { level: "CHECKPOINT", targetId: c2, module: "light_vehicle" }))[0]!;
    expect(last.after).toBe("Inactivo");
    const back = await revertChange(last.id);
    expect(back.state).toBeNull();
    await saveModuleChanges(sec, [back], "Reversión de prueba", "REVERT");
    expect(await prisma.moduleSetting.count({ where: { targetId: c2, moduleKey: "light_vehicle" } })).toBe(0);
    const h = await configHistory(sec, { level: "CHECKPOINT", targetId: c2, module: "light_vehicle" });
    expect(h[0]!.action).toBe("REVERT");
    expect(h.length).toBeGreaterThanOrEqual(2);
  });

  it("las plantillas del sistema existen y se aplican a una caseta", async () => {
    const t = await prisma.configTemplate.findUniqueOrThrow({ where: { key: "caseta_peatonal" }, include: { items: true } });
    expect(t.system).toBe(true);
    expect(await prisma.configTemplate.count({ where: { system: true } })).toBe(SYSTEM_TEMPLATES.length);
    const changes = await templateChanges(t.id, "CHECKPOINT", c2);
    expect(changes.find((c) => c.moduleKey === "cargo")?.state).toBe("INACTIVE");
    await saveModuleChanges(sec, changes, "Plantilla peatonal en C2", "TEMPLATE");
    expect((await prisma.moduleSetting.findFirstOrThrow({ where: { targetId: c2, moduleKey: "cargo" } })).state).toBe("INACTIVE");
  });

  it("copiar de C2 a C1 deja C1 igual (y borra lo que C2 no tiene)", async () => {
    await saveModuleChanges(sec, [{ moduleKey: "offline", level: "CHECKPOINT", targetId: c1, state: "INACTIVE" }], "Extra en C1 antes de copiar");
    const changes = await copyChanges("CHECKPOINT", c2, c1);
    expect(changes.find((c) => c.moduleKey === "offline")?.state).toBeNull();
    await saveModuleChanges(sec, changes, "Copia de C2 a C1", "COPY");
    const pick = async (t: string) => (await prisma.moduleSetting.findMany({ where: { level: "CHECKPOINT", targetId: t }, select: { moduleKey: true, state: true }, orderBy: { moduleKey: "asc" } }));
    expect(await pick(c1)).toEqual(await pick(c2));
    expect(await copyChanges("CHECKPOINT", c1, c1)).toEqual([]);
  });
});
