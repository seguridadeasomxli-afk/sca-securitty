/**
 * Guardias de configuración de módulos en el servidor (docs/CONFIGURACION_MODULOS.md §4, D-057, D-062):
 * una acción desactivada se rechaza aunque la petición llegue directa (Server Action, API o
 * sincronización), sin tocar la BD; lo abierto antes de desactivar se puede cerrar y lo capturado
 * sin conexión se valida contra la configuración de la hora de captura.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/auth/errors";
import { registerEmployeeEntry, registerEmployeeExit, registerExternalEntry, resolveCheckpoint, AccessError } from "@/lib/access/service";
import type { ExternalEntryInput } from "@/lib/access/schemas";
import { ModuleDisabledError, assertCheckpointActions, sitesWithAction } from "@/lib/modules/guards";
import { applyModuleChanges } from "@/lib/modules/write";
import type { ModuleChange } from "@/lib/modules/write";
import { createVisit } from "@/lib/visits/service";
import { analyticsScope } from "@/lib/analytics/scope";
import { monitorSites } from "@/lib/monitor/scope";
import { listCatalog } from "@/lib/catalogs/service";
import { getCatalog } from "@/lib/catalogs/definitions";
import { PNG, loadUser } from "./helpers";

let admin: CurrentUser;
let guard: CurrentUser;
let cpId: string;
let siteId: string;
let tij: string;
let orgId: string;
let ineId: string;
let hostId: string;
const touched: ModuleChange[] = [];

async function setState(changes: ModuleChange[], reason = "Prueba de guardias") {
  for (const c of changes) if (!touched.some((t) => t.moduleKey === c.moduleKey && t.level === c.level && t.targetId === c.targetId)) touched.push({ ...c, state: null });
  await applyModuleChanges(changes, { userId: admin.id, reason });
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function freeEmployee() {
  return prisma.employee.findFirstOrThrow({
    where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] } } } },
  });
}

async function external(overrides: Partial<ExternalEntryInput> = {}): Promise<ExternalEntryInput> {
  const badge = await prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type: "VISITOR", deletedAt: null } });
  return {
    clientId: randomUUID(),
    checkpointId: cpId,
    personType: "VISITOR",
    fullName: `Visitante Guardia ${randomUUID().slice(0, 6)}`,
    idTypeId: ineId,
    idNumber: `GUARDIA${Date.now()}${Math.floor(Math.random() * 1000)}`,
    companyName: "Empresa de Prueba S.A.",
    hostEmployeeId: hostId,
    reasonText: "Reunión de prueba",
    authorizedBy: "Anfitrión de prueba",
    badgeId: badge.id,
    items: [],
    personPhoto: PNG,
    idPhoto: PNG,
    signature: PNG,
    privacyAccepted: true,
    ...overrides,
  };
}

beforeAll(async () => {
  admin = await loadUser("superadmin");
  guard = await loadUser("guardia.mxl1");
  cpId = guard.checkpointIds[0]!;
  const cp = await resolveCheckpoint(guard, cpId);
  siteId = cp.siteId;
  orgId = cp.site.organizationId;
  tij = (await prisma.site.findUniqueOrThrow({ where: { code: "TIJ" } })).id;
  ineId = (await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } })).id;
  hostId = (await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } })).id;
});

afterAll(async () => {
  if (touched.length) await applyModuleChanges(touched, { userId: admin.id, reason: "Limpieza de prueba de guardias" });
});

describe("acciones de caseta desactivadas", () => {
  it("peatonal inactivo en la caseta: entrada rechazada (403) sin escribir; lo abierto antes sí sale", async () => {
    const open = await freeEmployee();
    const openedBefore = await registerEmployeeEntry(guard, { clientId: randomUUID(), checkpointId: cpId, code: open.badgeCode });
    expect(openedBefore.status).toBe("ok");
    await pause(20);

    await setState([{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cpId, state: "INACTIVE" }], "Caseta sin acceso peatonal");

    const emp = await prisma.employee.findFirstOrThrow({
      where: { siteId, status: "ACTIVE", deletedAt: null, id: { not: open.id }, accessRecords: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] } } } },
    });
    const clientId = randomUUID();
    const err = await registerEmployeeEntry(guard, { clientId, checkpointId: cpId, code: emp.badgeCode }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ModuleDisabledError);
    expect((err as ModuleDisabledError).status).toBe(403);
    expect((err as Error).message).toMatch(/Caseta sin acceso peatonal/);
    expect(await prisma.accessRecord.findUnique({ where: { clientId } })).toBeNull();

    const ext = await external();
    await expect(registerExternalEntry(guard, ext)).rejects.toBeInstanceOf(ModuleDisabledError);
    expect(await prisma.accessRecord.findUnique({ where: { clientId: ext.clientId } })).toBeNull();
    expect((await prisma.badge.findUniqueOrThrow({ where: { id: ext.badgeId! } })).status).toBe("AVAILABLE");

    // Cierre de lo abierto antes de desactivar (closesOpen)
    const exit = await registerEmployeeExit(guard, cpId, open.employeeNumber);
    expect(exit.message).toContain("Salida registrada");
  });

  it("sin conexión: lo capturado antes del cambio se acepta; lo capturado después, no (D-062)", async () => {
    await setState([{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cpId, state: null }], "Reactivar para prueba");
    await pause(20);
    const before = new Date();
    await pause(20);
    await setState([{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cpId, state: "INACTIVE" }], "Corte de prueba");
    const cp = await resolveCheckpoint(guard, cpId);

    await expect(assertCheckpointActions(guard, cp, "pedestrian.entry.employee", { at: before })).resolves.toBeUndefined();
    await expect(assertCheckpointActions(guard, cp, "pedestrian.entry.employee", { at: new Date() })).rejects.toBeInstanceOf(ModuleDisabledError);

    const emp = await freeEmployee();
    const r = await registerEmployeeEntry(guard, { clientId: randomUUID(), checkpointId: cpId, code: emp.badgeCode }, { capturedAt: before });
    expect(r.status).toBe("ok");
    await registerEmployeeExit(guard, cpId, emp.employeeNumber);
  });

  it("restricción por rol y excepción por usuario", async () => {
    await setState([{ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cpId, state: null }], "Reactivar para prueba");
    const cp = await resolveCheckpoint(guard, cpId);
    await setState([{ moduleKey: "pedestrian.entry.contractor", level: "ROLE", targetId: guard.roleId, state: "INACTIVE" }], "Oficiales sin contratistas");
    await expect(assertCheckpointActions(guard, cp, "pedestrian.entry.contractor")).rejects.toBeInstanceOf(ModuleDisabledError);
    await expect(assertCheckpointActions(guard, cp, "pedestrian.entry.visitor")).resolves.toBeUndefined();
    await setState([{ moduleKey: "pedestrian.entry.contractor", level: "USER", targetId: guard.id, state: "ACTIVE" }], "Oficial certificado");
    await expect(assertCheckpointActions(guard, cp, "pedestrian.entry.contractor")).resolves.toBeUndefined();
  });

  it("gafetes desactivados: la entrada externa no pide gafete y rechaza uno enviado", async () => {
    const withBadgeMissing = await external({ badgeId: null });
    await expect(registerExternalEntry(guard, withBadgeMissing)).rejects.toThrow(AccessError);

    await setState([{ moduleKey: "badges", level: "CHECKPOINT", targetId: cpId, state: "INACTIVE" }], "Caseta sin gafetes");
    const withBadge = await external();
    await expect(registerExternalEntry(guard, withBadge)).rejects.toBeInstanceOf(ModuleDisabledError);
    expect((await prisma.badge.findUniqueOrThrow({ where: { id: withBadge.badgeId! } })).status).toBe("AVAILABLE");

    const noBadge = await external({ badgeId: null });
    const r = await registerExternalEntry(guard, noBadge);
    expect(r.status).toBe("ok");
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { clientId: noBadge.clientId } });
    expect(rec.badgeId).toBeNull();
  });
});

describe("módulos por sitio", () => {
  it("visitas inactivas en el sitio: no se crean citas", async () => {
    await setState([{ moduleKey: "visits", level: "SITE", targetId: siteId, state: "INACTIVE" }], "Sitio sin pre-registro");
    const count = await prisma.visit.count({ where: { siteId } });
    await expect(
      createVisit(admin, { siteId, hostEmployeeId: hostId, visitorName: "Visitante De Prueba", date: "2027-01-15", start: "09:00", end: "10:00" }),
    ).rejects.toBeInstanceOf(ModuleDisabledError);
    expect(await prisma.visit.count({ where: { siteId } })).toBe(count);
  });

  it("analítica y monitor excluyen el sitio desactivado; los demás siguen", async () => {
    await setState(
      [
        { moduleKey: "analytics", level: "SITE", targetId: siteId, state: "INACTIVE" },
        { moduleKey: "monitor", level: "SITE", targetId: siteId, state: "INACTIVE" },
      ],
      "Sitio sin analítica ni monitor",
    );
    const a = await analyticsScope(admin, { sitio: siteId });
    expect(a.siteIds).toEqual([]);
    expect(a.sites.some((s) => s.id === siteId)).toBe(false);
    expect((await analyticsScope(admin, {})).siteIds).toContain(tij);

    const m = await monitorSites(admin, siteId);
    expect(m.available.some((s) => s.id === siteId)).toBe(false);
    expect(m.selected).not.toContain(siteId);
    expect(await sitesWithAction(admin, [siteId, tij], "monitor.site")).toEqual([tij]);
  });

  it("lista restringida inactiva en la organización: el catálogo no se consulta", async () => {
    await setState([{ moduleKey: "blacklist", level: "ORGANIZATION", targetId: orgId, state: "INACTIVE" }], "Sin gestión de lista restringida");
    await expect(listCatalog(getCatalog("lista-restringida")!, admin, {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});
