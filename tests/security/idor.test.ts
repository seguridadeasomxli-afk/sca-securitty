import "./helpers";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Ola 4.2 — IDOR y escalamiento horizontal a nivel de servicio: un usuario con el permiso correcto
 * intenta actuar sobre un recurso de OTRO sitio (o de otro anfitrión) adivinando su id. Cada intento
 * debe fallar y la BD debe quedar igual.
 */
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { acknowledgeAlert, releaseCargoRemotely, resolveAlert } from "@/lib/alerts/service";
import { requestAmendment } from "@/lib/access/amendments";
import { confirmHostArrival, registerExit } from "@/lib/access/service";
import { cancelVisit } from "@/lib/visits/service";
import { checkMuster, closeMuster, startMuster } from "@/lib/muster/service";
import { CATALOGS } from "@/lib/catalogs/definitions";
import { deactivateCatalogRecord, saveCatalogRecord } from "@/lib/catalogs/service";
import { dockAction, registerCargoEntry, updateYardLocation } from "@/lib/cargo/service";
import { addShiftLog } from "@/lib/shift/service";
import { departPensionToPlant, notifyDockCall, registerPensionLeave } from "@/lib/pension/service";
import { cancelDockCall, changeDockCall, requestDockCall } from "@/lib/pension/dock-calls";
import { createSession } from "@/lib/auth/sessions";
import { clearOnce, rateLimitReset } from "@/lib/rate-limit";
import { loadUser } from "./helpers";

let sup: CurrentUser; // supervisor.mxl: solo MXL
let host: CurrentUser; // anfitrion.mxl
let guard: CurrentUser; // guardia.mxl1: sin seal.release
let sec: CurrentUser; // seguridad: prepara escenarios en TIJ
let mxl: string;
let tij: string;
let tijCheckpoint: string;
let mxlCheckpoint: string;
const sids: string[] = [];
const createdAlerts: string[] = [];
let tijMuster: string | null = null;

async function withRecentAuth(u: CurrentUser): Promise<CurrentUser> {
  const { sid } = await createSession({ userId: u.id, idleMinutes: 30, ip: "192.0.2.91", userAgent: "vitest", mfaMethod: "totp" });
  sids.push(sid);
  const reauthAt = new Date();
  await prisma.userSession.update({ where: { id: sid }, data: { reauthAt } });
  return { ...u, sid, reauthAt };
}

async function resetAnomaly(u: CurrentUser) {
  await rateLimitReset(`xsite:${u.id}`);
  await clearOnce(`xsite-alert:${u.id}`);
  await prisma.securityAlert.updateMany({ where: { dedupeKey: `xsite:${u.id}`, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
}

async function tijAlert(status: "OPEN" | "ACKNOWLEDGED" = "OPEN") {
  const a = await prisma.alert.create({
    data: { siteId: tij, checkpointId: tijCheckpoint, type: "SEAL_MISMATCH", severity: "HIGH", title: "Prueba IDOR (ficticia)", status },
  });
  createdAlerts.push(a.id);
  return a;
}

beforeAll(async () => {
  [sup, host, guard, sec] = (await Promise.all(["supervisor.mxl", "anfitrion.mxl", "guardia.mxl1", "seguridad"].map((u) => loadUser(u)))) as [CurrentUser, CurrentUser, CurrentUser, CurrentUser];
  const sites = await prisma.site.findMany({ where: { code: { in: ["MXL", "TIJ"] } } });
  mxl = sites.find((s) => s.code === "MXL")!.id;
  tij = sites.find((s) => s.code === "TIJ")!.id;
  tijCheckpoint = (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: tij, active: true, deletedAt: null } })).id;
  mxlCheckpoint = sup.checkpointIds[0] ?? (await prisma.checkpoint.findFirstOrThrow({ where: { siteId: mxl, active: true, deletedAt: null } })).id;
  expect(sup.siteIds).toEqual([mxl]);
  await resetAnomaly(sup);
});

afterAll(async () => {
  if (tijMuster) await closeMuster(sec, tijMuster, "Cierre de prueba IDOR");
  if (createdAlerts.length) await prisma.alert.updateMany({ where: { id: { in: createdAlerts } }, data: { status: "RESOLVED", resolvedAt: new Date(), resolution: "Prueba IDOR" } });
  if (sids.length) await prisma.userSession.updateMany({ where: { id: { in: sids } }, data: { revokedAt: new Date() } });
  await resetAnomaly(sup);
  await resetAnomaly(host);
});

describe("IDOR entre sitios (supervisor de MXL contra recursos de TIJ)", () => {
  it("no atiende ni resuelve una alerta de otro sitio", async () => {
    const a = await tijAlert();
    await expect(acknowledgeAlert(sup, a.id)).rejects.toThrow(/no pertenece a tus sitios/);
    await expect(resolveAlert(sup, a.id, "Intento de resolver ajena")).rejects.toThrow(/no pertenece a tus sitios/);
    const after = await prisma.alert.findUniqueOrThrow({ where: { id: a.id } });
    expect(after).toMatchObject({ status: "OPEN", acknowledgedById: null, resolvedById: null });
  });

  it("no libera remotamente una salida bloqueada de otro sitio, ni con identidad recién confirmada", async () => {
    const a = await tijAlert();
    const fresh = await withRecentAuth(sup);
    await expect(releaseCargoRemotely(fresh, a.id, "Liberación desde otro sitio")).rejects.toThrow(/no pertenece a tus sitios/);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("OPEN");
  });

  it("no pide enmiendas de registros cerrados de otro sitio", async () => {
    const rec = await prisma.accessRecord.findFirstOrThrow({ where: { siteId: tij, status: "CLOSED", deletedAt: null } });
    const before = await prisma.recordAmendment.count({ where: { entityId: rec.id } });
    await expect(requestAmendment(sup, rec.id, { exitNotes: "x" } as never, "Justificación suficientemente larga")).rejects.toThrow(/Registro no encontrado/);
    expect(await prisma.recordAmendment.count({ where: { entityId: rec.id } })).toBe(before);
  });

  it("no inicia, marca ni cierra una evacuación de otro sitio", async () => {
    await expect(startMuster(sup, tij)).rejects.toThrow(/No tienes acceso/);
    tijMuster = (await startMuster(sec, tij)).musterId;
    const check = await prisma.musterCheck.findFirst({ where: { musterId: tijMuster } });
    if (check) await expect(checkMuster(sup, tijMuster, check.id, "PRESENT" as never)).rejects.toThrow();
    await expect(closeMuster(sup, tijMuster, "Cierre ajeno")).rejects.toThrow();
    expect((await prisma.musterEvent.findUniqueOrThrow({ where: { id: tijMuster } })).closedAt).toBeNull();
    if (check) expect((await prisma.musterCheck.findUniqueOrThrow({ where: { id: check.id } })).status).toBe(check.status);
  });

  it("no registra la salida de un registro de otro sitio desde su caseta ni usando una caseta ajena", async () => {
    const rec = await prisma.accessRecord.findFirst({ where: { siteId: tij, status: "OPEN", deletedAt: null, cargoAccessId: null } });
    if (!rec) return;
    const input = { recordId: rec.id, badgeReturned: true, verifiedItemIds: [], exitNotes: null };
    await expect(registerExit(sup, { ...input, checkpointId: mxlCheckpoint })).rejects.toThrow(/No se encontró el registro en este sitio/);
    await expect(registerExit(sup, { ...input, checkpointId: tijCheckpoint })).rejects.toThrow(/No estás asignado/);
    expect((await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } })).status).toBe("OPEN");
  });

  it("no mueve remolques del patio ni opera andenes de otro sitio", async () => {
    const stay = await prisma.yardStay.findFirst({ where: { siteId: tij, status: "IN_YARD" } });
    if (stay) {
      await expect(updateYardLocation(sup, stay.id, "Z-99")).rejects.toThrow(/No tienes acceso/);
      expect((await prisma.yardStay.findUniqueOrThrow({ where: { id: stay.id } })).location).toBe(stay.location);
    }
    const ca = await prisma.cargoAccess.findFirst({ where: { siteId: tij, status: "OPEN", deletedAt: null } });
    if (ca) {
      await expect(dockAction(sup, { action: "arrive", checkpointId: mxlCheckpoint, cargoAccessId: ca.id })).rejects.toThrow(/No se encontró la unidad/);
      await expect(dockAction(sup, { action: "arrive", checkpointId: tijCheckpoint, cargoAccessId: ca.id })).rejects.toThrow(/No estás asignado/);
      const after = await prisma.cargoAccess.findUniqueOrThrow({ where: { id: ca.id } });
      expect(after.dockArrivalAt?.getTime() ?? null).toBe(ca.dockArrivalAt?.getTime() ?? null);
    }
  });

  it("no escribe novedades en la bitácora de una caseta de otro sitio", async () => {
    const before = await prisma.shiftLogEntry.count({ where: { checkpointId: tijCheckpoint } });
    await expect(addShiftLog(sup, { checkpointId: tijCheckpoint, text: "Novedad inyectada", photos: [] })).rejects.toThrow(/No estás asignado/);
    expect(await prisma.shiftLogEntry.count({ where: { checkpointId: tijCheckpoint } })).toBe(before);
  });

  it("no da de baja ni edita registros de catálogos de otro sitio, ni mueve los propios a otro sitio", async () => {
    const defs = CATALOGS.filter((d) => d.siteScope && sup.permissions.has(d.managePermission));
    expect(defs.length).toBeGreaterThan(0);
    for (const def of defs) {
      const delegate = (prisma as unknown as Record<string, { findFirst: (a: unknown) => Promise<Record<string, unknown> | null> }>)[def.model]!;
      const scope = def.siteScope!;
      const foreign = await delegate.findFirst({ where: { AND: [def.baseWhere ?? {}, scope.where([tij]), { NOT: scope.where([mxl]) }] } });
      if (!foreign) continue;
      const res = await deactivateCatalogRecord(def, sup, String(foreign.id));
      expect(res.ok, `${def.key}: baja de registro de TIJ`).toBe(false);
      const still = await delegate.findFirst({ where: { id: foreign.id } });
      expect(still?.deletedAt ?? null).toEqual(foreign.deletedAt ?? null);
      expect(still?.active ?? null).toEqual(foreign.active ?? null);
      // Editar el ajeno con un siteId propio también se niega (el registro no está en su alcance).
      const asOwn = { ...foreign, siteId: mxl } as Record<string, unknown>;
      const saved = await saveCatalogRecord(def, sup, String(foreign.id), asOwn).then((r) => r.ok, () => false);
      expect(saved, `${def.key}: edición de registro de TIJ`).toBe(false);
      // Mover un registro propio a TIJ también se niega.
      const own = await delegate.findFirst({ where: { AND: [def.baseWhere ?? {}, { siteId: mxl }] } }).catch(() => null);
      if (own && "siteId" in own) {
        const moved = await saveCatalogRecord(def, sup, String(own.id), { ...own, siteId: tij }).then((r) => r.ok, () => false);
        expect(moved, `${def.key}: mover registro propio a TIJ`).toBe(false);
        expect((await delegate.findFirst({ where: { id: own.id } }))?.siteId).toBe(mxl);
      }
    }
  });
});

describe("IDOR en patio pensión (supervisor de TIJ contra unidades de MXL)", () => {
  it("no da salida del patio pensión a una unidad de otro sitio, ni desde su caseta ni desde la ajena", async () => {
    const tijSup = await loadUser("supervisor.tij");
    await resetAnomaly(tijSup);
    const stay = await prisma.pensionStay.findFirstOrThrow({ where: { siteId: mxl, status: { in: ["IN_PENSION", "CALLED"] } } });
    const tijCp = tijSup.checkpointIds[0] ?? tijCheckpoint;
    const input = { pensionStayId: stay.id, reason: "Intento de salida desde otro sitio" };
    await expect(registerPensionLeave(tijSup, { ...input, checkpointId: tijCp })).rejects.toThrow();
    await expect(registerPensionLeave(tijSup, { ...input, checkpointId: "cp_mxl_c4" })).rejects.toThrow(/No (tienes acceso|estás asignado)/);
    const after = await prisma.pensionStay.findUniqueOrThrow({ where: { id: stay.id } });
    expect(after).toMatchObject({ status: stay.status, departedAt: null, departureUserId: null });
    await resetAnomaly(tijSup);
  });
});

describe("IDOR en llamadas a andén (Embarques de otro sitio)", () => {
  it("no llama, cambia ni cancela llamadas de unidades de otro sitio", async () => {
    // Mismo rol y permisos que embarques.mxl, pero con alcance solo en TIJ
    const base = await loadUser("embarques.mxl");
    const foreign: CurrentUser = { ...base, siteIds: [tij] };
    await resetAnomaly(foreign);
    const stay = await prisma.pensionStay.findFirstOrThrow({ where: { siteId: mxl, status: "IN_PENSION" } });
    const dock = await prisma.dock.findFirstOrThrow({ where: { siteId: mxl, active: true, deletedAt: null } });
    const tijDock = await prisma.dock.findFirstOrThrow({ where: { siteId: tij, active: true, deletedAt: null } });
    const call = await prisma.dockCall.findFirstOrThrow({ where: { siteId: mxl, status: { in: ["PENDING", "NOTIFIED"] } } });
    const callsBefore = await prisma.dockCall.count({ where: { pensionStayId: stay.id } });

    await expect(requestDockCall(foreign, { pensionStayId: stay.id, dockId: tijDock.id, priority: "URGENT", note: null, confirmBusy: true })).rejects.toThrow(/No se encontró/);
    await expect(requestDockCall(foreign, { pensionStayId: stay.id, dockId: dock.id, priority: "URGENT", note: null, confirmBusy: true })).rejects.toThrow(/No se encontró/);
    await expect(changeDockCall(foreign, { dockCallId: call.id, dockId: dock.id, priority: "NORMAL", note: "x", confirmBusy: true })).rejects.toThrow(/No se encontró/);
    await expect(cancelDockCall(foreign, { dockCallId: call.id, reason: "Cancelación desde otro sitio" })).rejects.toThrow(/No se encontró/);

    expect(await prisma.dockCall.count({ where: { pensionStayId: stay.id } })).toBe(callsBefore);
    expect((await prisma.pensionStay.findUniqueOrThrow({ where: { id: stay.id } })).status).toBe("IN_PENSION");
    expect(await prisma.dockCall.findUniqueOrThrow({ where: { id: call.id } })).toMatchObject({ status: call.status, dockId: call.dockId, priority: call.priority, note: call.note });
    await resetAnomaly(foreign);
  });

  it("no usa un andén de otro sitio en una llamada de su sitio", async () => {
    const own = await loadUser("embarques.mxl");
    const stay = await prisma.pensionStay.findFirstOrThrow({ where: { siteId: mxl, status: "IN_PENSION" } });
    const tijDock = await prisma.dock.findFirstOrThrow({ where: { siteId: tij, active: true, deletedAt: null } });
    await expect(requestDockCall(own, { pensionStayId: stay.id, dockId: tijDock.id, priority: "NORMAL", note: null, confirmBusy: true })).rejects.toThrow(/andén no existe/);
    expect((await prisma.pensionStay.findUniqueOrThrow({ where: { id: stay.id } })).status).toBe("IN_PENSION");
  });
});

describe("IDOR al atender llamadas a andén (oficial de TIJ contra MXL)", () => {
  it("no avisa ni da salida a una llamada de otro sitio", async () => {
    const tijSup = await loadUser("supervisor.tij");
    await resetAnomaly(tijSup);
    const call = await prisma.dockCall.findFirstOrThrow({ where: { siteId: mxl, status: "PENDING" } });
    const tijCp = tijSup.checkpointIds[0] ?? tijCheckpoint;
    for (const fn of [notifyDockCall, departPensionToPlant]) {
      await expect(fn(tijSup, { checkpointId: tijCp, dockCallId: call.id })).rejects.toThrow();
      await expect(fn(tijSup, { checkpointId: "cp_mxl_c4", dockCallId: call.id })).rejects.toThrow(/No (tienes acceso|estás asignado)/);
    }
    expect(await prisma.dockCall.findUniqueOrThrow({ where: { id: call.id } })).toMatchObject({ status: "PENDING", notifiedAt: null, departedAt: null });
    const stay = await prisma.pensionStay.findUniqueOrThrow({ where: { id: call.pensionStayId } });
    expect(stay.status).toBe("CALLED");
    await resetAnomaly(tijSup);
  });

  it("la caseta de carga de otro sitio no atiende (ni consume) una llamada ajena", async () => {
    const tijGuard = await loadUser("guardia.tij4");
    const call = await prisma.dockCall.findFirstOrThrow({ where: { siteId: mxl, status: "PENDING" } });
    await prisma.dockCall.update({ where: { id: call.id }, data: { status: "EN_ROUTE" } });
    try {
      const exportId = (await prisma.operationType.findUniqueOrThrow({ where: { code: "EXPORT" } })).id;
      const carrier = await prisma.company.findFirstOrThrow({ where: { type: "CARRIER", status: "ACTIVE", deletedAt: null, restricted: { none: {} } } });
      const before = await prisma.cargoAccess.count();
      await expect(
        registerCargoEntry(tijGuard, {
          clientId: crypto.randomUUID(),
          checkpointId: tijGuard.checkpointIds[0]!,
          driver: { fullName: "Operador IDOR Prueba", licenseNumber: `LFIDOR${Date.now() % 100000}`, licenseType: "E", licenseExpiresAt: "2030-01-01", photo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" },
          carrierCompanyId: carrier.id,
          tractorPlate: "IDOR001",
          tractorEconomic: "IDOR-1",
          hasTrailer: false,
          trailer: null,
          movementCode: "EMPTY",
          operationTypeId: exportId,
          loadedOnEntry: false,
          seals: [],
          inspection: { items: Array.from({ length: 17 }, (_, i) => ({ point: i + 1, ok: true, notes: null, photo: null })), notes: null },
          dockCallId: call.id,
          companions: [],
        } as never),
      ).rejects.toThrow(/no existe en este sitio/);
      expect(await prisma.cargoAccess.count()).toBe(before);
      expect((await prisma.dockCall.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("EN_ROUTE");
    } finally {
      await prisma.dockCall.update({ where: { id: call.id }, data: { status: "PENDING" } });
    }
  });
});

describe("IDOR entre usuarios del mismo sitio", () => {
  it("un anfitrión no cancela la visita de otro anfitrión", async () => {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: host.id }, select: { employeeId: true } });
    const v = await prisma.visit.findFirst({ where: { siteId: mxl, status: "SCHEDULED", NOT: { hostEmployeeId: me.employeeId ?? "" } } });
    if (!v) return;
    await expect(cancelVisit(host, v.id)).rejects.toThrow();
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: v.id } })).status).toBe("SCHEDULED");
  });

  it("un anfitrión no confirma la llegada del visitante de otro anfitrión", async () => {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: host.id }, select: { employeeId: true } });
    const rec = await prisma.accessRecord.findFirst({
      where: { siteId: mxl, hostEmployeeId: { not: null }, hostConfirmedAt: null, NOT: { hostEmployeeId: me.employeeId ?? "" } },
    });
    if (!rec) return;
    await expect(confirmHostArrival(host, rec.id)).rejects.toThrow(/no es tuya/);
    expect((await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } })).hostConfirmedAt).toBeNull();
  });
});

describe("Escalamiento vertical: liberación de sello sin permiso", () => {
  it("un oficial no libera una salida bloqueada de su propio sitio", async () => {
    expect(guard.permissions.has("seal.release")).toBe(false);
    const a = await prisma.alert.create({
      data: { siteId: mxl, checkpointId: mxlCheckpoint, type: "SEAL_MISMATCH", severity: "HIGH", title: "Prueba escalamiento (ficticia)" },
    });
    createdAlerts.push(a.id);
    await expect(releaseCargoRemotely(await withRecentAuth(guard), a.id, "Me libero solo")).rejects.toThrow(/No tienes permiso/);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("OPEN");
  });
});
