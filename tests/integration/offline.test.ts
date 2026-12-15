import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { registerEmployeeEntry, registerEmployeeExit, registerExit, registerExternalEntry, resolveCheckpoint } from "@/lib/access/service";
import type { ExternalEntryInput } from "@/lib/access/schemas";
import { PNG, loadUser } from "./helpers";

let guard: CurrentUser;
let cpId: string;
let siteId: string;
let ineId: string;
let hostId: string;

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

async function external(overrides: Partial<ExternalEntryInput> = {}): Promise<ExternalEntryInput> {
  const badge = await prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type: "VISITOR", deletedAt: null } });
  return {
    clientId: randomUUID(),
    checkpointId: cpId,
    personType: "VISITOR",
    fullName: `Visitante Offline ${randomUUID().slice(0, 6)}`,
    idTypeId: ineId,
    idNumber: `OFF${Date.now()}${Math.floor(Math.random() * 1000)}`,
    companyName: "Empresa de Prueba S.A.",
    hostEmployeeId: hostId,
    reasonText: "Reunión",
    authorizedBy: "Anfitrión",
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
  guard = await loadUser("guardia.mxl1");
  cpId = guard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(guard, cpId)).siteId;
  ineId = (await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } })).id;
  hostId = (await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } })).id;
});

describe("cola sin conexión (D-048)", () => {
  it("entrada y salida de empleado con la hora de captura, idempotentes al reenviar", async () => {
    const t0 = new Date();
    const emp = await prisma.employee.findFirstOrThrow({
      where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: "OPEN" } } },
    });
    const capturedIn = minutesAgo(40);
    const clientId = randomUUID();
    const r1 = await registerEmployeeEntry(guard, { clientId, checkpointId: cpId, code: emp.badgeCode }, { capturedAt: capturedIn });
    const r2 = await registerEmployeeEntry(guard, { clientId, checkpointId: cpId, code: emp.badgeCode }, { capturedAt: capturedIn });
    expect(r1.status).toBe("ok");
    expect(r2.status === "ok" && r1.status === "ok" && r2.recordId === r1.recordId).toBe(true);
    const rec = await prisma.accessRecord.findFirstOrThrow({ where: { clientId } });
    expect(rec.entryAt.getTime()).toBe(capturedIn.getTime());
    expect(rec.entrySyncedAt).not.toBeNull();

    const exitId = randomUUID();
    const capturedOut = minutesAgo(10);
    const x1 = await registerEmployeeExit(guard, cpId, emp.badgeCode, { clientId: exitId, capturedAt: capturedOut });
    const x2 = await registerEmployeeExit(guard, cpId, emp.badgeCode, { clientId: exitId, capturedAt: capturedOut });
    expect(x2.recordId).toBe(x1.recordId);
    expect(x2.message).toMatch(/ya estaba registrada/);
    const closed = await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } });
    expect(closed.status).toBe("CLOSED");
    expect(closed.exitAt!.getTime()).toBe(capturedOut.getTime());
    expect(closed.exitClientId).toBe(exitId);
    // Sin alerta de «salida sin entrada» por el reenvío
    expect(await prisma.alert.count({ where: { type: "EXIT_WITHOUT_ENTRY", createdAt: { gte: t0 }, details: { path: ["employeeNumber"], equals: emp.employeeNumber } } })).toBe(0);
  });

  it("la salida nunca queda antes de la entrada (reloj del dispositivo)", async () => {
    const r = await registerExternalEntry(guard, await external());
    if (r.status !== "ok") throw new Error("entrada");
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: r.recordId } });
    await registerExit(guard, { clientId: randomUUID(), checkpointId: cpId, recordId: rec.id, badgeReturned: true, verifiedItemIds: [], exitNotes: null }, { capturedAt: minutesAgo(30) });
    const closed = await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } });
    expect(closed.exitAt!.getTime()).toBe(rec.entryAt.getTime());
  });

  it("lista restringida capturada sin conexión: registra la entrada y alerta para localizar", async () => {
    const blocked = await prisma.restrictedEntry.findFirstOrThrow({ where: { targetType: "PERSON", level: "BLOCK", siteId: null, idNumber: { not: null } } });
    const r = await registerExternalEntry(guard, await external({ fullName: blocked.fullName!, idNumber: blocked.idNumber! }), { capturedAt: minutesAgo(15) });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.warnings.join(" ")).toMatch(/lista restringida/);
    const alert = await prisma.alert.findFirstOrThrow({ where: { accessRecordId: r.recordId, type: "RESTRICTED_MATCH" } });
    expect(alert.severity).toBe("CRITICAL");
    expect(alert.title).toMatch(/localizar/);
    // limpieza: salida para no dejar a la persona dentro
    await registerExit(guard, { checkpointId: cpId, recordId: r.recordId, badgeReturned: true, verifiedItemIds: [], exitNotes: null });
  });

  it("gafete asignado dos veces sin conexión: entra sin gafete y alerta", async () => {
    const first = await external();
    const a = await registerExternalEntry(guard, first);
    expect(a.status).toBe("ok");
    const b = await registerExternalEntry(guard, await external({ badgeId: first.badgeId }), { capturedAt: minutesAgo(5) });
    expect(b.status).toBe("ok");
    if (b.status !== "ok" || a.status !== "ok") return;
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: b.recordId } });
    expect(rec.badgeId).toBeNull();
    expect(b.warnings.join(" ")).toMatch(/ya estaba asignado/);
    for (const id of [a.recordId, b.recordId]) await registerExit(guard, { checkpointId: cpId, recordId: id, badgeReturned: id === a.recordId ? true : null, verifiedItemIds: [], exitNotes: null });
  });
});
