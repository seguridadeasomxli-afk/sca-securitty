import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { requestAmendment, reviewAmendment } from "@/lib/access/amendments";
import { AccessError, registerEmployeeEntry, registerExit, resolveCheckpoint } from "@/lib/access/service";
import { loadUser } from "./helpers";

let guard: CurrentUser;
let sup: CurrentUser;
let manager: CurrentUser;
let cpId: string;

beforeAll(async () => {
  guard = await loadUser("guardia.mxl1");
  sup = await loadUser("supervisor.mxl");
  manager = await loadUser("seguridad");
  cpId = guard.checkpointIds[0]!;
});

describe("enmiendas de registros cerrados", () => {
  it("solicitud, autorización por otra persona y auditoría con antes/después", async () => {
    const siteId = (await resolveCheckpoint(guard, cpId)).siteId;
    const emp = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: "OPEN" } } }, skip: 3 });
    const e = await registerEmployeeEntry(guard, { clientId: randomUUID(), checkpointId: cpId, code: emp.badgeCode });
    if (e.status !== "ok") throw new Error("entrada");
    await expect(requestAmendment(sup, e.recordId, { notes: "x" }, "Justificación larga")).rejects.toThrow(/cerrados/);
    await registerExit(guard, { checkpointId: cpId, recordId: e.recordId, badgeReturned: null, verifiedItemIds: [], exitNotes: null });
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: e.recordId } });
    const newExit = new Date(rec.exitAt!.getTime() - 60_000).toISOString();

    const newEntry = new Date(rec.entryAt.getTime() - 10 * 60_000).toISOString();
    const a = await requestAmendment(sup, rec.id, { entryAt: newEntry, exitAt: newExit, notes: "Salida real según CCTV" }, "El guardia registró la salida tarde (CCTV 10:05)");
    await expect(requestAmendment(sup, rec.id, { notes: "otra" }, "Segunda enmienda pendiente")).rejects.toThrow(/pendiente/);
    await expect(reviewAmendment(sup, a.id, true)).rejects.toBeInstanceOf(AccessError); // no puede autorizar la propia
    await expect(reviewAmendment(guard, a.id, true)).rejects.toThrow(/permiso/);
    expect((await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } })).notes).toBeNull(); // nada cambia sin autorización

    await reviewAmendment(manager, a.id, true);
    const after = await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id } });
    expect(after.exitAt!.toISOString()).toBe(newExit);
    expect(after.entryAt.toISOString()).toBe(newEntry);
    expect(after.notes).toBe("Salida real según CCTV");
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "AMEND", entityId: rec.id } });
    expect((log.before as Record<string, unknown>).notes).toBeNull();
    expect((log.after as Record<string, unknown>).notes).toBe("Salida real según CCTV");
    await expect(reviewAmendment(manager, a.id, false)).rejects.toThrow(/pendiente/);
  });
});
