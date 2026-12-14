import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import type { PermissionKey } from "@/lib/rbac/permissions";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import {
  AccessError,
  registerEmployeeEntry,
  registerEmployeeExit,
  registerExit,
  registerExternalEntry,
  resolveCheckpoint,
} from "@/lib/access/service";
import { resolveScan } from "@/lib/access/queries";
import type { ExternalEntryInput } from "@/lib/access/schemas";

// Evidencias de prueba en un directorio temporal
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = mkdtempSync(path.join(tmpdir(), "sca-evid-"));
process.env.AUTH_SECRET ??= "test-secret";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

async function loadUser(username: string): Promise<CurrentUser> {
  const u = await prisma.user.findUniqueOrThrow({
    where: { username },
    include: { role: { include: { permissions: { include: { permission: true } } } }, sites: true, checkpoints: true },
  });
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    username: u.username,
    roleKey: u.role.key,
    roleName: u.role.name,
    idleMinutes: 15,
    totpEnabled: u.totpEnabled,
    permissions: new Set(u.role.permissions.map((rp) => rp.permission.key as PermissionKey)),
    siteIds: ORG_WIDE_ROLES.has(u.role.key) ? null : u.sites.map((s) => s.siteId),
    checkpointIds: u.checkpoints.map((c) => c.checkpointId),
  };
}

let guard: CurrentUser;
let cpId: string;
let siteId: string;
let ineId: string;
let hostId: string;

async function freeBadge(type: "VISITOR" | "CONTRACTOR" | "SUPPLIER" | "TEMPORARY" = "VISITOR") {
  return prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type, deletedAt: null } });
}

async function external(overrides: Partial<ExternalEntryInput> = {}): Promise<ExternalEntryInput> {
  return {
    clientId: randomUUID(),
    checkpointId: cpId,
    personType: "VISITOR",
    fullName: `Visitante Prueba ${randomUUID().slice(0, 6)}`,
    idTypeId: ineId,
    idNumber: `PRUEBA${Date.now()}${Math.floor(Math.random() * 1000)}`,
    companyName: "Empresa de Prueba S.A.",
    hostEmployeeId: hostId,
    reasonText: "Reunión de prueba",
    authorizedBy: "Anfitrión de prueba",
    badgeId: (await freeBadge()).id,
    items: [{ description: "Laptop de prueba", serialNumber: "SN-1" }],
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
  const cp = await resolveCheckpoint(guard, cpId);
  siteId = cp.siteId;
  ineId = (await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } })).id;
  hostId = (await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } })).id;
});

describe("caseta: empleados", () => {
  it("registra entrada en 2 toques, es idempotente y rechaza duplicado", async () => {
    const emp = await prisma.employee.findFirstOrThrow({
      where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] } } } },
    });
    const clientId = randomUUID();
    const r1 = await registerEmployeeEntry(guard, { clientId, checkpointId: cpId, code: emp.badgeCode });
    expect(r1.status).toBe("ok");
    const again = await registerEmployeeEntry(guard, { clientId, checkpointId: cpId, code: emp.badgeCode });
    expect(again.status === "ok" && r1.status === "ok" && again.recordId === r1.recordId).toBe(true);

    const alertsBefore = await prisma.alert.count({ where: { type: "DUPLICATE_ENTRY" } });
    await expect(registerEmployeeEntry(guard, { clientId: randomUUID(), checkpointId: cpId, code: emp.employeeNumber })).rejects.toBeInstanceOf(AccessError);
    expect(await prisma.alert.count({ where: { type: "DUPLICATE_ENTRY" } })).toBe(alertsBefore + 1);

    const scan = await resolveScan(siteId, emp.badgeCode);
    expect(scan.kind === "employee" && scan.insideRecordId).toBeTruthy();

    const exit = await registerEmployeeExit(guard, cpId, emp.employeeNumber);
    expect(exit.message).toContain("Salida registrada");
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { clientId } });
    expect(rec.status).toBe("CLOSED");
    expect(rec.exitUserId).toBe(guard.id);
  });

  it("salida sin entrada genera alerta", async () => {
    const emp = await prisma.employee.findFirstOrThrow({
      where: { siteId, status: "ACTIVE", deletedAt: null, accessRecords: { none: { status: { in: ["OPEN", "EXIT_BLOCKED"] } } } },
    });
    const before = await prisma.alert.count({ where: { type: "EXIT_WITHOUT_ENTRY" } });
    await expect(registerEmployeeExit(guard, cpId, emp.badgeCode)).rejects.toBeInstanceOf(AccessError);
    expect(await prisma.alert.count({ where: { type: "EXIT_WITHOUT_ENTRY" } })).toBe(before + 1);
  });

  it("el guardia no opera en casetas no asignadas", async () => {
    const other = await prisma.checkpoint.findFirstOrThrow({ where: { id: { notIn: guard.checkpointIds } } });
    await expect(resolveCheckpoint(guard, other.id)).rejects.toBeInstanceOf(AccessError);
  });
});

describe("caseta: visitantes", () => {
  it("registra entrada con fotos, firma y gafete; salida sin gafete genera alerta", async () => {
    const input = await external();
    const r = await registerExternalEntry(guard, input);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: r.recordId }, include: { items: true } });
    expect(rec.status).toBe("OPEN");
    expect(rec.privacyAcceptedAt).not.toBeNull();
    expect(await prisma.evidence.count({ where: { entityType: "AccessRecord", entityId: rec.id } })).toBe(3);
    expect((await prisma.badge.findUniqueOrThrow({ where: { id: input.badgeId } })).status).toBe("ASSIGNED");

    // No se puede asignar un gafete ya asignado
    await expect(registerExternalEntry(guard, await external({ badgeId: input.badgeId }))).rejects.toThrow(/no está disponible/);

    const x = await registerExit(guard, { checkpointId: cpId, recordId: rec.id, badgeReturned: false, verifiedItemIds: [], exitNotes: null });
    expect(x.warnings.join(" ")).toMatch(/extraviado/);
    expect((await prisma.badge.findUniqueOrThrow({ where: { id: input.badgeId } })).status).toBe("LOST");
    expect(await prisma.alert.count({ where: { accessRecordId: rec.id, type: "BADGE_NOT_RETURNED" } })).toBe(1);
    const closed = await prisma.accessRecord.findUniqueOrThrow({ where: { id: rec.id }, include: { items: true } });
    expect(closed.items[0]!.verifiedAtExit).toBe(false);
  });

  it("lista restringida con bloqueo total: niega y genera alerta crítica", async () => {
    const blocked = await prisma.restrictedEntry.findFirstOrThrow({ where: { targetType: "PERSON", level: "BLOCK", siteId: null, idNumber: { not: null } } });
    const input = await external({ fullName: blocked.fullName!, idNumber: blocked.idNumber! });
    const r = await registerExternalEntry(guard, input);
    expect(r.status).toBe("denied");
    if (r.status !== "denied") return;
    const rec = await prisma.accessRecord.findUniqueOrThrow({ where: { id: r.recordId } });
    expect(rec.status).toBe("DENIED");
    expect(rec.badgeId).toBeNull();
    expect(await prisma.alert.count({ where: { accessRecordId: rec.id, type: "RESTRICTED_MATCH", severity: "CRITICAL" } })).toBe(1);
    expect((await prisma.badge.findUniqueOrThrow({ where: { id: input.badgeId } })).status).toBe("AVAILABLE");
  });

  it("requiere supervisor: alerta crítica, credenciales válidas y excepción auditada", async () => {
    const restricted = await prisma.restrictedEntry.findFirstOrThrow({ where: { targetType: "PERSON", level: "REQUIRES_SUPERVISOR", siteId: null } });
    const input = await external({ fullName: restricted.fullName!, idNumber: restricted.idNumber! });
    const first = await registerExternalEntry(guard, input);
    expect(first.status).toBe("needs_supervisor");
    if (first.status !== "needs_supervisor") return;
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: first.alertId } })).severity).toBe("CRITICAL");

    await expect(
      registerExternalEntry(guard, { ...input, alertId: first.alertId, supervisor: { username: "supervisor.mxl", password: "incorrecta", justification: "Autorizado por gerencia del sitio" } }),
    ).rejects.toBeInstanceOf(AccessError);
    // Un supervisor de otro sitio no puede autorizar
    await expect(
      registerExternalEntry(guard, { ...input, alertId: first.alertId, supervisor: { username: "supervisor.tij", password: "Demo2026!", justification: "Autorizado por gerencia del sitio" } }),
    ).rejects.toBeInstanceOf(AccessError);

    const ok = await registerExternalEntry(guard, {
      ...input,
      alertId: first.alertId,
      supervisor: { username: "supervisor.mxl", password: "Demo2026!", justification: "Autorizado por gerencia del sitio" },
    });
    expect(ok.status).toBe("ok");
    if (ok.status !== "ok") return;
    const auth = await prisma.exceptionAuthorization.findFirstOrThrow({ where: { entityType: "AccessRecord", entityId: ok.recordId } });
    expect(auth.type).toBe("RESTRICTED_OVERRIDE");
    expect((await prisma.alert.findUniqueOrThrow({ where: { id: first.alertId } })).accessRecordId).toBe(ok.recordId);
    expect(await prisma.auditLog.count({ where: { action: "EXCEPTION_AUTHORIZED", entityId: auth.id } })).toBe(1);
    await registerExit(guard, { checkpointId: cpId, recordId: ok.recordId, badgeReturned: true, verifiedItemIds: [], exitNotes: null });
  });

  it("cita pre-registrada: el QR se resuelve y la visita pasa a «en sitio»", async () => {
    const visit = await prisma.visit.findFirstOrThrow({
      where: { siteId, status: "SCHEDULED", scheduledStart: { lte: new Date(Date.now() + 2 * 3600_000) }, scheduledEnd: { gte: new Date() } },
    });
    const scan = await resolveScan(siteId, `SCA-VISITA:${visit.qrToken}`);
    expect(scan.kind).toBe("visit");
    const r = await registerExternalEntry(guard, await external({ visitId: visit.id, fullName: visit.visitorName, hostEmployeeId: visit.hostEmployeeId }));
    expect(r.status).toBe("ok");
    const v = await prisma.visit.findUniqueOrThrow({ where: { id: visit.id } });
    expect(v.status).toBe("ARRIVED");
    const reuse = await resolveScan(siteId, `SCA-VISITA:${visit.qrToken}`);
    expect(reuse.kind).toBe("none");
  });
});
