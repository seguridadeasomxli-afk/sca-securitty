import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { AccessError, resolveCheckpoint } from "@/lib/access/service";
import { acknowledgeAlert, releaseCargoRemotely, resolveAlert } from "@/lib/alerts/service";
import { dispatchAlerts, runAlertSweeps } from "@/lib/alerts/sweeps";
import { dockAction, registerCargoEntry, registerCargoExit } from "@/lib/cargo/service";
import type { CargoEntryInput, SealInput } from "@/lib/cargo/schemas";
import { addLateEntries, checkMuster, closeMuster, startMuster } from "@/lib/muster/service";
import { musterDetail } from "@/lib/muster/queries";
import { subscribeLive, type LiveEvent } from "@/lib/realtime/bus";
import { addShiftLog, handoverSummary, registerHandover } from "@/lib/shift/service";
import { PNG, loadUser, rnd } from "./helpers";

let guard: CurrentUser; // caseta de carga MXL
let sup: CurrentUser;
let cp: string;
let siteId: string;
let carrierId: string;
let exportId: string;
const events: LiveEvent[] = [];
let unsubscribe: () => void = () => undefined;

const seal = (number: string): SealInput => ({ number, type: "BOLT", position: "Puerta", photo: PNG });
const inspection = () => ({ items: Array.from({ length: 17 }, (_, i) => ({ point: i + 1, ok: true, notes: null, photo: null })), notes: null });

function cargo(): CargoEntryInput {
  const id = rnd(5);
  return {
    clientId: randomUUID(),
    checkpointId: cp,
    driver: { fullName: `Chofer RT ${id}`, licenseNumber: `LR${id}${rnd(4)}`, licenseType: "E", licenseExpiresAt: "2030-01-01", photo: PNG },
    carrierCompanyId: carrierId,
    tractorPlate: `RT${id}`,
    tractorEconomic: `RT-${id}`,
    hasTrailer: true,
    trailer: { economic: `RR-${id}`, plate: `RR${id}`, type: "DRY_VAN", containerNumber: null },
    movementCode: "LOAD",
    operationTypeId: exportId,
    shipmentCode: `EMB-RT-${id}`,
    loadedOnEntry: false,
    seals: [seal(`E${rnd(7)}`), seal(`E${rnd(7)}`)],
    inspection: inspection(),
    companions: [],
  } as CargoEntryInput;
}

async function waitFor<T>(fn: () => T | undefined, ms = 5000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v !== undefined) return v;
    if (Date.now() - t0 > ms) throw new Error("timeout esperando evento en vivo");
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  guard = await loadUser("guardia.mxl7");
  sup = await loadUser("supervisor.mxl");
  cp = guard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(guard, cp)).siteId;
  carrierId = (await prisma.company.findFirstOrThrow({ where: { type: "CARRIER", status: "ACTIVE", deletedAt: null, restricted: { none: {} } } })).id;
  exportId = (await prisma.operationType.findUniqueOrThrow({ where: { code: "EXPORT" } })).id;
  unsubscribe = subscribeLive((e) => events.push(e));
  await new Promise((r) => setTimeout(r, 500)); // LISTEN activo
});

afterAll(() => unsubscribe());

describe("tiempo real (pg NOTIFY)", () => {
  it("la entrada de un tracto con 2 sellos e inspección de 17 puntos se publica al confirmar", async () => {
    const t0 = Date.now();
    const r = await registerCargoEntry(guard, cargo());
    if (r.status !== "ok") throw new Error("entrada bloqueada");
    const ev = await waitFor(() => events.find((e) => e.entityType === "CargoAccess" && e.entityId === r.cargoAccessId));
    expect(ev.siteId).toBe(siteId);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("alertas", () => {
  it("liberación remota: el supervisor libera desde Alertas y la caseta registra la salida sin credenciales", async () => {
    const r = await registerCargoEntry(guard, cargo());
    if (r.status !== "ok") throw new Error("entrada bloqueada");
    const id = r.cargoAccessId;
    const dock = await prisma.dock.findFirstOrThrow({
      where: { siteId, active: true, cargoAccess: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] }, dockArrivalAt: { not: null }, dockReleasedAt: null } } },
    });
    await dockAction(guard, { action: "assign", checkpointId: cp, cargoAccessId: id, dockId: dock.id });
    await dockAction(guard, { action: "arrive", checkpointId: cp, cargoAccessId: id });
    const s1 = `L${rnd(7)}`;
    await dockAction(guard, { action: "release", checkpointId: cp, cargoAccessId: id, loadingSeals: [seal(s1), seal(`L${rnd(7)}`)] });
    const exit = { checkpointId: cp, cargoAccessId: id, trailerMode: "same" as const, loadedOnExit: true, seals: [seal(s1), seal(`X${rnd(7)}`)], inspection: inspection() };
    const b = await registerCargoExit(guard, exit);
    expect(b.status).toBe("blocked");
    if (b.status !== "blocked") return;

    // No se puede resolver mientras siga bloqueada; el guardia no puede liberar
    await expect(resolveAlert(sup, b.alertId, "Revisado en sitio")).rejects.toBeInstanceOf(AccessError);
    await expect(releaseCargoRemotely(guard, b.alertId, "Intento sin permiso")).rejects.toBeInstanceOf(AccessError);

    await releaseCargoRemotely(sup, b.alertId, "Sello cambiado por aduana, verificado con fotografía.");
    const acked = await prisma.alert.findUniqueOrThrow({ where: { id: b.alertId } });
    expect(acked.status).toBe("ACKNOWLEDGED");
    expect(acked.acknowledgedById).toBe(sup.id);

    const ok = await registerCargoExit(guard, exit);
    expect(ok.status).toBe("ok");
    const closed = await prisma.cargoAccess.findUniqueOrThrow({ where: { id } });
    expect(closed.status).toBe("CLOSED");
    expect(closed.releaseAuthorizationId).toBeNull();
    expect(await prisma.exceptionAuthorization.count({ where: { entityId: id, type: "SEAL_RELEASE" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "EXIT_RELEASE_REMOTE" } })).toBe(1);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: b.alertId } })).status).toBe("RESOLVED");
  });

  it("atender y resolver registran quién y cuándo", async () => {
    const a = await prisma.alert.create({ data: { siteId, type: "BADGE_NOT_RETURNED", severity: "MEDIUM", title: "Prueba atención", notifiedAt: new Date() } });
    await acknowledgeAlert(sup, a.id);
    await expect(resolveAlert(sup, a.id, "   ")).rejects.toBeInstanceOf(AccessError);
    await resolveAlert(sup, a.id, "Gafete recuperado en recepción");
    const r = await prisma.alert.findUniqueOrThrow({ where: { id: a.id } });
    expect(r.status).toBe("RESOLVED");
    expect(r.acknowledgedById).toBe(sup.id);
    expect(r.resolvedById).toBe(sup.id);
    expect(r.resolution).toBe("Gafete recuperado en recepción");
    expect(await prisma.auditLog.count({ where: { entityId: a.id, action: { in: ["ALERT_ACK", "ALERT_RESOLVED"] } } })).toBe(2);
  });

  it("las revisiones periódicas son idempotentes", async () => {
    await runAlertSweeps();
    const second = await runAlertSweeps();
    expect(second).toEqual({ overstay: 0, visitorNoHost: 0, utilityOverdue: 0, expiredDocuments: 0, dockCallOverdue: 0 });
  });

  it("el despachador avisa una sola vez y crea notificaciones a supervisores del sitio", async () => {
    await dispatchAlerts(); // pendientes previos
    const a = await prisma.alert.create({ data: { siteId, type: "OFF_HOURS_ENTRY", severity: "MEDIUM", title: `Despacho ${rnd(4)}` } });
    expect(await dispatchAlerts()).toBeGreaterThanOrEqual(1);
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: a.id } })).notifiedAt).not.toBeNull();
    expect(await prisma.notification.count({ where: { userId: sup.id, body: a.title } })).toBe(1);
    expect(await dispatchAlerts()).toBe(0);
  });
});

describe("evacuación", () => {
  it("la lista es exactamente quienes están dentro; un segundo inicio devuelve la misma", async () => {
    await prisma.musterEvent.updateMany({ where: { siteId, closedAt: null }, data: { closedAt: new Date() } });
    const open = await prisma.accessRecord.findMany({ where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null }, select: { id: true } });
    const m = await startMuster(guard, siteId);
    expect(m.created).toBe(true);
    const again = await startMuster(guard, siteId);
    expect(again).toEqual({ musterId: m.musterId, created: false });
    const d = (await musterDetail(m.musterId))!;
    expect(new Set(d.rows.map((r) => r.recordId))).toEqual(new Set(open.map((o) => o.id)));
    expect(d.counts.pending + d.counts.exited).toBe(open.length);

    // Entra alguien después: aparece como pendiente de agregar
    const late = await registerCargoEntry(guard, cargo());
    expect(late.status).toBe("ok");
    expect((await musterDetail(m.musterId))!.lateEntries).toBeGreaterThanOrEqual(1);
    expect(await addLateEntries(guard, m.musterId)).toBeGreaterThanOrEqual(1);

    const first = d.rows[0]!;
    await checkMuster(guard, m.musterId, first.checkId, "PRESENT");
    const after = (await musterDetail(m.musterId))!;
    expect(after.counts.present).toBe(1);
    expect(after.rows.find((r) => r.checkId === first.checkId)?.checkedBy).toBe(guard.name);

    await closeMuster(guard, m.musterId, "Simulacro");
    await expect(checkMuster(guard, m.musterId, first.checkId, "MISSING")).rejects.toBeInstanceOf(AccessError);
    const actions = (await prisma.auditLog.findMany({ where: { entityId: m.musterId }, select: { action: true } })).map((a) => a.action);
    expect(actions.filter((a) => a === "MUSTER_START")).toHaveLength(1);
    expect(actions).toContain("MUSTER_CHECK");
    expect(actions.filter((a) => a === "MUSTER_CLOSE")).toHaveLength(1);
  });
});

describe("turno", () => {
  it("novedades con foto y entrega firmada por quien recibe", async () => {
    const logId = await addShiftLog(guard, { checkpointId: cp, text: "Novedad de prueba", photos: [PNG] });
    expect(await prisma.evidence.count({ where: { entityType: "ShiftLogEntry", entityId: logId, kind: "LOG_PHOTO" } })).toBe(1);
    const s = await handoverSummary(cp);
    expect(s.log.some((l) => l.text === "Novedad de prueba")).toBe(true);

    // Un compañero del mismo sitio con permiso de entrega
    const mate = await prisma.user.findFirstOrThrow({
      where: { id: { not: guard.id }, username: { startsWith: "guardia.mxl" }, active: true, totpEnabled: false },
    });
    const base = { checkpointId: cp, outgoingSignature: PNG, incomingSignature: PNG };
    await expect(registerHandover(guard, { ...base, incoming: { username: mate.username, password: "incorrecta" } })).rejects.toBeInstanceOf(AccessError);
    await expect(registerHandover(guard, { ...base, incoming: { username: guard.username, password: "Demo2026!" } })).rejects.toBeInstanceOf(AccessError);
    await expect(registerHandover(guard, { ...base, incoming: { username: "guardia.tij1", password: "Demo2026!" } })).rejects.toBeInstanceOf(AccessError);
    const id = await registerHandover(guard, { ...base, notes: "Sin pendientes", incoming: { username: mate.username, password: "Demo2026!" } });
    const h = await prisma.shiftHandover.findUniqueOrThrow({ where: { id } });
    expect(h.incomingUserId).toBe(mate.id);
    expect(h.shiftId).not.toBeNull();
    expect(await prisma.evidence.count({ where: { entityType: "ShiftHandover", entityId: id, kind: "SIGNATURE" } })).toBe(2);
    // El siguiente periodo empieza en esta entrega
    expect(new Date((await handoverSummary(cp)).since).getTime()).toBe(h.createdAt.getTime());
  });
});
