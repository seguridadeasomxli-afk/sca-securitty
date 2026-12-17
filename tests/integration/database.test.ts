import { PrismaClient } from "@prisma/client";
import { pgAdapter } from "@/lib/prisma-adapter";
import { afterAll, describe, expect, it } from "vitest";
import { computeAuditHash } from "@/lib/audit-core";

const prisma = new PrismaClient({ adapter: pgAdapter() });
afterAll(() => prisma.$disconnect());

class Rollback extends Error {}
/** Ejecuta dentro de una transacción que siempre se revierte (no altera los datos demo). */
async function inRollback(fn: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<void>) {
  await prisma
    .$transaction(async (tx) => {
      await fn(tx);
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
}

describe("garantías de la base de datos", () => {
  it("la bitácora de auditoría rechaza UPDATE y DELETE", async () => {
    const row = await prisma.auditLog.findFirstOrThrow();
    // Con el rol sca_app lo niega el permiso; con el dueño, el trigger (ambas capas, SEC-003)
    await expect(prisma.$executeRaw`UPDATE audit_logs SET action = 'X' WHERE id = ${row.id}`).rejects.toThrow(/solo inserción|permission denied/);
    await expect(prisma.$executeRaw`DELETE FROM audit_logs WHERE id = ${row.id}`).rejects.toThrow(/solo inserción|permission denied/);
  });

  it("el hash de la bitácora coincide con su contenido", async () => {
    const row = await prisma.auditLog.findFirstOrThrow({ orderBy: { id: "asc" } });
    expect(computeAuditHash(row)).toBe(row.hash);
  });

  it("un empleado no puede tener dos entradas abiertas", async () => {
    const open = await prisma.accessRecord.findFirst({ where: { status: "OPEN", employeeId: { not: null } } });
    const base = open ?? (await prisma.accessRecord.findFirstOrThrow({ where: { employeeId: { not: null } } }));
    await expect(
      inRollback(async (tx) => {
        const clone = { ...base, id: undefined, createdAt: undefined, updatedAt: undefined, status: "OPEN" as const, exitAt: null, customFields: {} };
        await tx.accessRecord.create({ data: { ...clone, clientId: crypto.randomUUID() } });
        await tx.accessRecord.create({ data: { ...clone, clientId: crypto.randomUUID() } });
      }),
    ).rejects.toThrow(/Unique constraint/);
  });

  it("una placa de tracto no puede tener dos entradas abiertas", async () => {
    const base = await prisma.cargoAccess.findFirstOrThrow({ where: { status: "CLOSED" } });
    await expect(
      inRollback(async (tx) => {
        const clone = { ...base, id: undefined, createdAt: undefined, updatedAt: undefined, status: "OPEN" as const, exitAt: null, companions: [], customFields: {} };
        await tx.cargoAccess.create({ data: { ...clone, clientId: crypto.randomUUID() } });
        await tx.cargoAccess.create({ data: { ...clone, clientId: crypto.randomUUID() } });
      }),
    ).rejects.toThrow(/Unique constraint/);
  });

  it("el clientId del dispositivo es idempotente", async () => {
    const base = await prisma.accessRecord.findFirstOrThrow({ where: { status: "CLOSED" } });
    await expect(
      inRollback(async (tx) => {
        await tx.accessRecord.create({ data: { ...base, id: undefined, createdAt: undefined, updatedAt: undefined, customFields: {} } });
      }),
    ).rejects.toThrow(/Unique constraint/);
  });
});

describe("datos demo", () => {
  it("4 sitios con 2–3 casetas cada uno", async () => {
    const sites = await prisma.site.findMany({ include: { _count: { select: { checkpoints: true } } } });
    expect(sites.map((s) => s.code).sort()).toEqual(["CUA", "ENS", "MXL", "TIJ"]);
    for (const s of sites) expect(s._count.checkpoints).toBeGreaterThanOrEqual(2);
    expect(sites.find((s) => s.code === "CUA")!.timezone).toBe("America/Mexico_City");
    expect(sites.find((s) => s.code === "MXL")!.timezone).toBe("America/Tijuana");
  });

  it("cubre 90 días de operación", async () => {
    const agg = await prisma.accessRecord.aggregate({ _min: { entryAt: true }, _max: { entryAt: true } });
    const days = (agg._max.entryAt!.getTime() - agg._min.entryAt!.getTime()) / 86_400_000;
    expect(days).toBeGreaterThan(88);
  });

  it("existe un usuario demo por rol", async () => {
    const roles = await prisma.role.findMany({ include: { _count: { select: { users: true } } } });
    for (const r of roles) expect(r._count.users, r.key).toBeGreaterThan(0);
  });
});
