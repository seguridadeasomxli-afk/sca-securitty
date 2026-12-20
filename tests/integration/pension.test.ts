import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ModuleDisabledError } from "@/lib/modules/guards";
import { AccessError } from "@/lib/access/service";
import { pensionArrivalSchema, type PensionArrivalInput } from "@/lib/pension/schemas";
import { registerPensionArrival, registerPensionLeave } from "@/lib/pension/service";
import { pensionInventory } from "@/lib/pension/queries";
import { cancelDockCall, changeDockCall, requestDockCall } from "@/lib/pension/dock-calls";
import { shippingBoard } from "@/lib/pension/shipping";
import { PNG, loadUser, rnd } from "./helpers";

let guard: CurrentUser; // caseta 4 · patio pensión MXL
let shipping: CurrentUser; // embarques.mxl
let cargoGuard: CurrentUser; // caseta de carga MXL (pensión apagada)
let cp: string;
let siteId: string;
let carrierId: string;
let loadId: string;
let exportId: string;

function arrival(o: Partial<PensionArrivalInput> = {}): PensionArrivalInput {
  const id = rnd(5);
  return pensionArrivalSchema.parse({
    clientId: randomUUID(),
    checkpointId: cp,
    kind: "UNIT_WITH_DRIVER",
    driver: { fullName: `Operador Pensión ${id}`, licenseNumber: `LP${id}${rnd(4)}`, licenseType: "E", licenseExpiresAt: "2030-01-01", photo: PNG },
    carrierCompanyId: carrierId,
    tractorPlate: `PN${id}`,
    tractorEconomic: `PN-${id}`,
    hasTrailer: true,
    trailer: { economic: `RPN-${id}`, plate: `RN${id}`, type: "DRY_VAN", containerNumber: null },
    movementTypeId: loadId,
    operationTypeId: exportId,
    shipmentCode: `EMB-PN-${id}`,
    loaded: true,
    seals: [{ number: `PS${id}1`, type: "BOLT", position: "Puerta", photo: PNG }],
    ...o,
  });
}

beforeAll(async () => {
  guard = await loadUser("guardia.mxl10");
  shipping = await loadUser("embarques.mxl");
  cargoGuard = await loadUser("guardia.mxl7");
  cp = guard.checkpointIds[0]!;
  siteId = (await prisma.checkpoint.findUniqueOrThrow({ where: { id: cp } })).siteId;
  carrierId = (await prisma.company.findFirstOrThrow({ where: { type: "CARRIER", status: "ACTIVE", deletedAt: null, restricted: { none: {} } } })).id;
  loadId = (await prisma.movementType.findUniqueOrThrow({ where: { code: "LOAD" } })).id;
  exportId = (await prisma.operationType.findUniqueOrThrow({ where: { code: "EXPORT" } })).id;
});

describe("patio pensión", () => {
  it("registra la llegada con sellos y foto, es idempotente y no crea personas dentro de la planta", async () => {
    const input = arrival();
    const r = await registerPensionArrival(guard, input);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const again = await registerPensionArrival(guard, input);
    expect(again).toMatchObject({ status: "ok", pensionStayId: r.pensionStayId });

    const stay = await prisma.pensionStay.findUniqueOrThrow({ where: { id: r.pensionStayId }, include: { seals: true } });
    expect(stay.status).toBe("IN_PENSION");
    expect(stay.seals.map((s) => s.number)).toEqual(input.seals.map((s) => s.number));
    expect(stay.driverPersonId).toBeTruthy();
    // Licencia cifrada en la BD (la extensión la descifra al leer)
    const raw = await prisma.$queryRaw<{ licenseNumber: string }[]>`SELECT "licenseNumber" FROM pension_stays WHERE id = ${stay.id}`;
    expect(raw[0]!.licenseNumber).not.toBe(input.driver!.licenseNumber);
    expect(await prisma.evidence.count({ where: { entityType: "PensionSeal", entityId: stay.seals[0]!.id, kind: "SEAL_PHOTO" } })).toBe(1);
    // El patio pensión está fuera del perímetro: no hay registro de persona dentro (no entra a evacuación)
    expect(await prisma.accessRecord.count({ where: { personId: stay.driverPersonId!, status: "OPEN" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityType: "PensionStay", entityId: stay.id, action: "PENSION_ARRIVAL" } })).toBe(1);

    const rows = await pensionInventory(siteId, { q: input.tractorEconomic! });
    expect(rows.map((x) => x.id)).toContain(stay.id);

    // El mismo tracto no puede registrarse dos veces
    await expect(registerPensionArrival(guard, arrival({ tractorPlate: input.tractorPlate, clientId: randomUUID() }))).rejects.toThrow(AccessError);
  });

  it("registra remolque solo sin operador", async () => {
    const id = rnd(5);
    const r = await registerPensionArrival(
      guard,
      arrival({ kind: "TRAILER_ONLY", driver: null, tractorPlate: null, tractorEconomic: null, trailer: { economic: `RSN-${id}`, plate: null, type: "DRY_VAN", containerNumber: null } }),
    );
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const stay = await prisma.pensionStay.findUniqueOrThrow({ where: { id: r.pensionStayId } });
    expect(stay).toMatchObject({ kind: "TRAILER_ONLY", driverName: null, tractorPlate: null, trailerEconomic: `RSN-${id}` });
  });

  it("una unidad cargada sin sellos no pasa la validación", () => {
    const parsed = pensionArrivalSchema.safeParse({ ...arrival(), seals: [] });
    expect(parsed.success).toBe(false);
  });

  it("salida sin llamada cierra la estancia y cancela la llamada vigente", async () => {
    const r = await registerPensionArrival(guard, arrival());
    if (r.status !== "ok") throw new Error("llegada no registrada");
    const dock = await prisma.dock.findFirstOrThrow({ where: { siteId, active: true, deletedAt: null } });
    const call = await prisma.dockCall.create({ data: { siteId, pensionStayId: r.pensionStayId, dockId: dock.id, requestedById: guard.id, requestedAt: new Date() } });
    await prisma.pensionStay.update({ where: { id: r.pensionStayId }, data: { status: "CALLED" } });

    await expect(registerPensionLeave(guard, { checkpointId: cp, pensionStayId: r.pensionStayId, reason: "Cita reprogramada por el cliente" })).resolves.toBeTruthy();
    const stay = await prisma.pensionStay.findUniqueOrThrow({ where: { id: r.pensionStayId } });
    expect(stay.status).toBe("LEFT");
    expect(stay.departureUserId).toBe(guard.id);
    expect((await prisma.dockCall.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("CANCELLED");
    await expect(registerPensionLeave(guard, { checkpointId: cp, pensionStayId: r.pensionStayId, reason: "Otra vez" })).rejects.toThrow(AccessError);
  });

  it("la caseta de carga no registra llegadas a pensión (módulo apagado ahí)", async () => {
    const cargoCp = cargoGuard.checkpointIds[0]!;
    const before = await prisma.pensionStay.count();
    await expect(registerPensionArrival(cargoGuard, arrival({ checkpointId: cargoCp }))).rejects.toThrow(ModuleDisabledError);
    expect(await prisma.pensionStay.count()).toBe(before);
  });
});

describe("llamadas a andén (Embarques)", () => {
  async function freeDocks() {
    const docks = await prisma.dock.findMany({ where: { siteId, active: true, deletedAt: null }, orderBy: { code: "asc" } });
    const busy = new Set([
      ...(await prisma.cargoAccess.findMany({ where: { siteId, status: { in: ["OPEN", "EXIT_BLOCKED"] }, dockReleasedAt: null, dockId: { not: null } }, select: { dockId: true } })).map((c) => c.dockId),
      ...(await prisma.dockCall.findMany({ where: { siteId, status: { in: ["PENDING", "NOTIFIED", "EN_ROUTE"] } }, select: { dockId: true } })).map((c) => c.dockId),
    ]);
    return { all: docks, free: docks.filter((d) => !busy.has(d.id)), busy: docks.filter((d) => busy.has(d.id)) };
  }

  it("llama, cambia de andén (vuelve a pendiente) y cancela; la unidad regresa a espera", async () => {
    const r = await registerPensionArrival(guard, arrival());
    if (r.status !== "ok") throw new Error("llegada no registrada");
    const { free } = await freeDocks();
    expect(free.length).toBeGreaterThan(1);

    const call = await requestDockCall(shipping, { pensionStayId: r.pensionStayId, dockId: free[0]!.id, priority: "URGENT", note: "Descargar primero", confirmBusy: false });
    expect(call.status).toBe("ok");
    if (call.status !== "ok") return;
    expect((await prisma.pensionStay.findUniqueOrThrow({ where: { id: r.pensionStayId } })).status).toBe("CALLED");
    // Una sola llamada vigente por unidad
    await expect(requestDockCall(shipping, { pensionStayId: r.pensionStayId, dockId: free[1]!.id, priority: "NORMAL", note: null, confirmBusy: true })).rejects.toThrow(AccessError);

    // El guardia ya avisó: un cambio de andén obliga a avisar de nuevo
    await prisma.dockCall.update({ where: { id: call.dockCallId }, data: { status: "NOTIFIED", notifiedAt: new Date(), notifiedById: guard.id } });
    const ch = await changeDockCall(shipping, { dockCallId: call.dockCallId, dockId: free[1]!.id, priority: "NORMAL", note: null, confirmBusy: false });
    expect(ch.status).toBe("ok");
    expect(await prisma.dockCall.findUniqueOrThrow({ where: { id: call.dockCallId } })).toMatchObject({ dockId: free[1]!.id, status: "PENDING", notifiedAt: null, priority: "NORMAL" });

    // El tablero de Embarques no expone datos personales
    const board = await shippingBoard(siteId);
    const row = board.pension.find((p) => p.id === r.pensionStayId)!;
    expect(row.call?.dockId).toBe(free[1]!.id);
    expect(JSON.stringify(board)).not.toMatch(/Operador Pensión|LP[A-Z0-9]{9}/);
    expect(board.docks.find((d) => d.id === free[1]!.id)?.state).toBe("called");

    await cancelDockCall(shipping, { dockCallId: call.dockCallId, reason: "El cliente pospuso la carga" });
    expect((await prisma.dockCall.findUniqueOrThrow({ where: { id: call.dockCallId } })).status).toBe("CANCELLED");
    expect((await prisma.pensionStay.findUniqueOrThrow({ where: { id: r.pensionStayId } })).status).toBe("IN_PENSION");
    expect(await prisma.auditLog.count({ where: { entityType: "DockCall", entityId: call.dockCallId } })).toBe(3);
  });

  it("pide confirmación si el andén ya tiene una llamada u ocupación", async () => {
    const a = await registerPensionArrival(guard, arrival());
    const b = await registerPensionArrival(guard, arrival());
    if (a.status !== "ok" || b.status !== "ok") throw new Error("llegada no registrada");
    const dock = (await freeDocks()).free[0]!;
    const first = await requestDockCall(shipping, { pensionStayId: a.pensionStayId, dockId: dock.id, priority: "NORMAL", note: null, confirmBusy: false });
    expect(first.status).toBe("ok");
    const second = await requestDockCall(shipping, { pensionStayId: b.pensionStayId, dockId: dock.id, priority: "NORMAL", note: null, confirmBusy: false });
    expect(second.status).toBe("confirm");
    expect((await prisma.pensionStay.findUniqueOrThrow({ where: { id: b.pensionStayId } })).status).toBe("IN_PENSION");
    const forced = await requestDockCall(shipping, { pensionStayId: b.pensionStayId, dockId: dock.id, priority: "NORMAL", note: null, confirmBusy: true });
    expect(forced.status).toBe("ok");
  });
});
