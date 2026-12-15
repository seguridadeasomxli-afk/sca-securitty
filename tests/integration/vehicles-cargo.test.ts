import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { AccessError, resolveCheckpoint } from "@/lib/access/service";
import { registerUtilityDeparture, registerUtilityReturn, registerVehicleEntry, registerVehicleExit } from "@/lib/vehicles/service";
import { dockAction, registerCargoEntry, registerCargoExit } from "@/lib/cargo/service";
import type { CargoEntryInput, InspectionInput, SealInput } from "@/lib/cargo/schemas";
import type { VehicleEntryInput } from "@/lib/vehicles/schemas";
import { PNG, demoTotp, loadUser, rnd } from "./helpers";

let vGuard: CurrentUser; // caseta vehicular MXL
let cGuard: CurrentUser; // caseta de carga MXL
let vCp: string;
let cCp: string;
let siteId: string;
let carrierId: string;
let exportId: string;

const SUP = { username: "supervisor.mxl", password: "Demo2026!", totp: "", justification: "Verificado en sitio con evidencia fotográfica." };

function inspection(failed: number[] = []): InspectionInput {
  return {
    items: Array.from({ length: 17 }, (_, i) => ({
      point: i + 1,
      ok: !failed.includes(i + 1),
      notes: failed.includes(i + 1) ? "Hallazgo de prueba" : null,
      photo: failed.includes(i + 1) ? PNG : null,
    })),
    notes: null,
  };
}

const seal = (number: string): SealInput => ({ number, type: "BOLT", position: "Puerta derecha", photo: PNG });

function cargo(overrides: Partial<CargoEntryInput> = {}): CargoEntryInput {
  const id = rnd(5);
  return {
    clientId: randomUUID(),
    checkpointId: cCp,
    driver: { fullName: `Chofer Prueba ${id}`, licenseNumber: `LF${id}${rnd(4)}`, licenseType: "E", licenseExpiresAt: "2030-01-01", photo: PNG },
    carrierCompanyId: carrierId,
    tractorPlate: `T${id}`,
    tractorEconomic: `TP-${id}`,
    hasTrailer: true,
    trailer: { economic: `RP-${id}`, plate: `R${id}`, type: "DRY_VAN", containerNumber: null },
    movementCode: "LOAD",
    operationTypeId: exportId,
    shipmentCode: `EMB-T-${id}`,
    loadedOnEntry: false,
    seals: [],
    inspection: inspection(),
    companions: [],
    ...overrides,
  };
}

beforeAll(async () => {
  vGuard = await loadUser("guardia.mxl4");
  cGuard = await loadUser("guardia.mxl7");
  vCp = vGuard.checkpointIds[0]!;
  cCp = cGuard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(cGuard, cCp)).siteId;
  carrierId = (await prisma.company.findFirstOrThrow({ where: { type: "CARRIER", status: "ACTIVE", deletedAt: null, restricted: { none: {} } } })).id;
  exportId = (await prisma.operationType.findUniqueOrThrow({ where: { code: "EXPORT" } })).id;
});

describe("vehículos ligeros", () => {
  async function freeEmployee() {
    return prisma.employee.findFirstOrThrow({
      where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] } } } },
    });
  }
  const entry = (o: Partial<VehicleEntryInput>): VehicleEntryInput => ({
    clientId: randomUUID(),
    checkpointId: vCp,
    category: "EMPLOYEE",
    plate: `P${rnd(6)}`,
    make: "Nissan",
    model: "Versa",
    color: "Gris",
    driver: { kind: "employee", value: "SIN-ASIGNAR" },
    occupants: [],
    checklist: {},
    photos: [],
    ...o,
  });

  it("registra empleado con su vehículo, rechaza placa duplicada y cierra ambos a la salida", async () => {
    const emp = await freeEmployee();
    const input = entry({ driver: { kind: "employee", value: emp.employeeNumber } });
    const r = await registerVehicleEntry(vGuard, input);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const rec = await prisma.accessRecord.findFirstOrThrow({ where: { employeeId: emp.id, status: "OPEN" } });
    expect(rec.vehicleAccessId).toBe(r.vehicleAccessId);
    expect(await prisma.vehicle.count({ where: { plate: input.plate } })).toBe(1);
    // Idempotente
    const again = await registerVehicleEntry(vGuard, input);
    expect(again.status === "ok" && again.vehicleAccessId).toBe(r.vehicleAccessId);
    // Placa duplicada
    const other = await freeEmployee();
    await expect(registerVehicleEntry(vGuard, entry({ plate: input.plate, driver: { kind: "employee", value: other.employeeNumber } }))).rejects.toBeInstanceOf(AccessError);

    const out = await registerVehicleExit(vGuard, { checkpointId: vCp, vehicleAccessId: r.vehicleAccessId, closeRecordIds: [rec.id], checklist: {} });
    expect(out.message).toContain("Salida registrada");
    expect((await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } })).status).toBe("CLOSED");
    expect((await prisma.vehicleAccess.findUniqueOrThrow({ where: { id: r.vehicleAccessId } })).status).toBe("CLOSED");
  });

  it("niega vehículo en lista restringida con alerta crítica", async () => {
    const plate = `B${rnd(6)}`;
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: "seguridad" } });
    await prisma.restrictedEntry.create({ data: { targetType: "VEHICLE", plate, reason: "Reporte de robo (prueba)", level: "BLOCK", createdById: admin.id } });
    const emp = await freeEmployee();
    const r = await registerVehicleEntry(vGuard, entry({ plate, category: "VISITOR", photos: [PNG], driver: { kind: "employee", value: emp.employeeNumber } }));
    expect(r.status).toBe("denied");
    if (r.status !== "denied") return;
    const alert = await prisma.alert.findFirstOrThrow({ where: { vehicleAccessId: r.vehicleAccessId } });
    expect(alert.severity).toBe("CRITICAL");
    // El empleado no quedó registrado dentro
    expect(await prisma.accessRecord.count({ where: { employeeId: emp.id, status: "OPEN" } })).toBe(0);
  });

  it("controla salida y regreso de utilitarios", async () => {
    const v = await prisma.vehicle.findFirstOrThrow({ where: { category: "COMPANY_UTILITY", deletedAt: null, active: true, utilityTrips: { none: { status: "OPEN" } } } });
    const emp = await freeEmployee();
    const last = await prisma.utilityTrip.findFirst({ where: { vehicleId: v.id, odometerIn: { not: null } }, orderBy: { returnedAt: "desc" } });
    const km = (last?.odometerIn ?? 1000) + 5;
    if (last?.odometerIn) {
      await expect(
        registerUtilityDeparture(vGuard, { clientId: randomUUID(), checkpointId: vCp, vehicleId: v.id, responsibleCode: emp.employeeNumber, destination: "Proveedor", authorizedBy: "Gerente", expectedReturn: "23:59", odometerOut: last.odometerIn - 10, fuelOut: 75, checklist: {}, photos: [] }),
      ).rejects.toBeInstanceOf(AccessError);
    }
    const dep = await registerUtilityDeparture(vGuard, { clientId: randomUUID(), checkpointId: vCp, vehicleId: v.id, responsibleCode: emp.employeeNumber, destination: "Proveedor", authorizedBy: "Gerente", expectedReturn: "23:59", odometerOut: km, fuelOut: 75, checklist: {}, photos: [] });
    await expect(
      registerUtilityDeparture(vGuard, { clientId: randomUUID(), checkpointId: vCp, vehicleId: v.id, responsibleCode: emp.employeeNumber, destination: "Otro", authorizedBy: "Gerente", expectedReturn: "23:59", odometerOut: km, fuelOut: 75, checklist: {}, photos: [] }),
    ).rejects.toBeInstanceOf(AccessError);
    await expect(registerUtilityReturn(vGuard, { checkpointId: vCp, tripId: dep.tripId, odometerIn: km - 1, fuelIn: 50, checklist: {}, photos: [] })).rejects.toBeInstanceOf(AccessError);
    const back = await registerUtilityReturn(vGuard, { checkpointId: vCp, tripId: dep.tripId, odometerIn: km + 42, fuelIn: 50, checklist: {}, photos: [] });
    expect(back.message).toContain("42 km");
    expect((await prisma.utilityTrip.findUniqueOrThrow({ where: { id: dep.tripId } })).status).toBe("CLOSED");
  });
});

describe("transporte de carga", () => {
  it("carga completa: andén con sellos, salida bloqueada por sello distinto y liberada por supervisor", async () => {
    const input = cargo();
    const r = await registerCargoEntry(cGuard, input);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const id = r.cargoAccessId;
    const driverRec = await prisma.accessRecord.findFirstOrThrow({ where: { cargoAccessId: id } });
    expect(driverRec.personType).toBe("DRIVER");
    expect(driverRec.status).toBe("OPEN");
    expect(await prisma.inspectionItem.count({ where: { inspection: { cargoAccessId: id } } })).toBe(17);

    // Tracto duplicado
    await expect(registerCargoEntry(cGuard, cargo({ tractorPlate: input.tractorPlate }))).rejects.toBeInstanceOf(AccessError);

    const dock = await prisma.dock.findFirstOrThrow({
      where: { siteId, active: true, cargoAccess: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] }, dockArrivalAt: { not: null }, dockReleasedAt: null } } },
    });
    await dockAction(cGuard, { action: "assign", checkpointId: cCp, cargoAccessId: id, dockId: dock.id });
    await dockAction(cGuard, { action: "arrive", checkpointId: cCp, cargoAccessId: id });
    await expect(dockAction(cGuard, { action: "release", checkpointId: cCp, cargoAccessId: id, loadingSeals: [] })).rejects.toBeInstanceOf(AccessError);
    const s1 = `S${rnd(7)}`;
    const s2 = `S${rnd(7)}`;
    await dockAction(cGuard, { action: "release", checkpointId: cCp, cargoAccessId: id, loadingSeals: [seal(s1), seal(s2)] });

    // Salida con un sello distinto: bloqueada + alerta crítica
    const exit = { checkpointId: cCp, cargoAccessId: id, trailerMode: "same" as const, loadedOnExit: true, seals: [seal(s1), seal(`X${rnd(7)}`)], inspection: inspection() };
    const b1 = await registerCargoExit(cGuard, exit);
    expect(b1.status).toBe("blocked");
    if (b1.status !== "blocked") return;
    const alert = await prisma.alert.findUniqueOrThrow({ where: { id: b1.alertId } });
    expect(alert.type).toBe("SEAL_MISMATCH");
    expect(alert.severity).toBe("CRITICAL");
    const blockedUnit = await prisma.cargoAccess.findUniqueOrThrow({ where: { id } });
    expect(blockedUnit.status).toBe("EXIT_BLOCKED");
    // Al guardia no se le revela el número esperado que falta (s2); la alerta sí lo conserva
    expect([...b1.reasons, blockedUnit.blockedReason].join(" ")).not.toContain(s2);
    expect(JSON.stringify(alert.details)).toContain(s2);
    // Reintento: misma alerta, sin duplicar sellos
    const b2 = await registerCargoExit(cGuard, exit);
    expect(b2.status === "blocked" && b2.alertId).toBe(b1.alertId);
    expect(await prisma.seal.count({ where: { cargoAccessId: id, phase: "EXIT" } })).toBe(2);
    // Supervisor de otro sitio o contraseña incorrecta: no libera
    await expect(registerCargoExit(cGuard, { ...exit, supervisor: { ...SUP, username: "supervisor.tij", totp: await demoTotp("supervisor.tij") } })).rejects.toBeInstanceOf(AccessError);
    await expect(registerCargoExit(cGuard, { ...exit, supervisor: { ...SUP, password: "x" } })).rejects.toBeInstanceOf(AccessError);
    // Supervisor del sitio: libera y la unidad sale
    const ok = await registerCargoExit(cGuard, { ...exit, supervisor: { ...SUP, totp: await demoTotp("supervisor.mxl") } });
    expect(ok.status).toBe("ok");
    const closed = await prisma.cargoAccess.findUniqueOrThrow({ where: { id } });
    expect(closed.status).toBe("CLOSED");
    expect(closed.blockedReason).toBeNull();
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: b1.alertId } })).status).toBe("RESOLVED");
    expect(await prisma.exceptionAuthorization.count({ where: { entityId: id, type: "SEAL_RELEASE" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "EXIT_RELEASED" } })).toBe(1);
    expect((await prisma.accessRecord.findUniqueOrThrow({ where: { id: driverRec.id } })).status).toBe("CLOSED");
  });

  it("sale sin supervisor cuando los sellos coinciden", async () => {
    const r = await registerCargoEntry(cGuard, cargo({ movementCode: "TRAILER_SWAP", shipmentCode: null, loadedOnEntry: true, seals: [seal("ABC1234567")] }));
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const ok = await registerCargoExit(cGuard, { checkpointId: cCp, cargoAccessId: r.cargoAccessId, trailerMode: "same", loadedOnExit: true, seals: [seal("abc-1234567")], inspection: inspection() });
    expect(ok.status).toBe("ok");
  });

  it("inspección rechazada: la unidad no ingresa", async () => {
    const r = await registerCargoEntry(cGuard, cargo({ inspection: inspection([3, 12]) }));
    expect(r.status).toBe("denied");
    if (r.status !== "denied") return;
    const ca = await prisma.cargoAccess.findUniqueOrThrow({ where: { id: r.cargoAccessId } });
    expect(ca.status).toBe("DENIED");
    expect(await prisma.alert.count({ where: { cargoAccessId: ca.id, type: "INSPECTION_REJECTED" } })).toBe(1);
    expect(await prisma.accessRecord.count({ where: { cargoAccessId: ca.id } })).toBe(0);
  });

  it("sello de entrada distinto al documentado en el embarque bloquea la salida", async () => {
    const code = `EMB-D-${rnd(5)}`;
    await prisma.shipment.create({ data: { siteId, code, documentedSeals: ["DOC1111111", "DOC2222222"], operationTypeId: exportId } });
    const r = await registerCargoEntry(cGuard, cargo({ movementCode: "UNLOAD", shipmentCode: code, loadedOnEntry: true, seals: [seal("DOC1111111"), seal("ZZZ9999999")] }));
    expect(r.status).toBe("blocked");
    if (r.status !== "blocked") return;
    const ca = await prisma.cargoAccess.findUniqueOrThrow({ where: { id: r.cargoAccessId }, include: { seals: true } });
    expect(ca.status).toBe("EXIT_BLOCKED");
    expect(ca.seals.find((s) => s.number === "ZZZ9999999")?.matches).toBe(false);
    expect(await prisma.alert.count({ where: { cargoAccessId: ca.id, type: "SEAL_MISMATCH", severity: "CRITICAL" } })).toBe(1);
    // Aun con sellos correctos a la salida, requiere supervisor
    const b = await registerCargoExit(cGuard, { checkpointId: cCp, cargoAccessId: ca.id, trailerMode: "same", loadedOnExit: false, seals: [] });
    expect(b.status).toBe("blocked");
  });

  it("drop & hook: deja su remolque en patio y engancha otro", async () => {
    const r = await registerCargoEntry(cGuard, cargo({ movementCode: "TRAILER_SWAP", shipmentCode: null }));
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const hook = await prisma.yardStay.findFirstOrThrow({ where: { siteId, status: "IN_YARD", loaded: false } });
    const ok = await registerCargoExit(cGuard, {
      checkpointId: cCp,
      cargoAccessId: r.cargoAccessId,
      trailerMode: "yard",
      yardStayId: hook.id,
      dropLocation: "Cajón 99",
      droppedLoaded: false,
      loadedOnExit: false,
      seals: [],
    });
    expect(ok.status).toBe("ok");
    const ca = await prisma.cargoAccess.findUniqueOrThrow({ where: { id: r.cargoAccessId } });
    expect(ca.exitTrailerId).toBe(hook.trailerId);
    const dropped = await prisma.yardStay.findFirstOrThrow({ where: { arrivalCargoAccessId: ca.id } });
    expect(dropped.status).toBe("IN_YARD");
    expect(dropped.location).toBe("Cajón 99");
    expect((await prisma.trailer.findUniqueOrThrow({ where: { id: ca.entryTrailerId! } })).yardStatus).toBe("IN_YARD");
    expect((await prisma.yardStay.findUniqueOrThrow({ where: { id: hook.id } })).status).toBe("DEPARTED");
    expect((await prisma.trailer.findUniqueOrThrow({ where: { id: hook.trailerId } })).yardStatus).toBe("DEPARTED");
    // El remolque que quedó en patio no puede volver a entrar
    await expect(
      registerCargoEntry(cGuard, cargo({ trailer: { economic: ca.entryTrailerEconomic!, plate: ca.entryTrailerPlate, type: "DRY_VAN", containerNumber: null }, carrierCompanyId: carrierId })),
    ).rejects.toBeInstanceOf(AccessError);
  });
});
