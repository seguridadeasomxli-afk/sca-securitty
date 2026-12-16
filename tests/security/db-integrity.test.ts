/**
 * SEC-003 / SEC-020 · Integridad a nivel base de datos. Cada prueba intenta el ataque con la
 * conexión de la aplicación y demuestra que PostgreSQL lo rechaza.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownerClient, appDbRole, loadUser, PNG } from "./helpers";
import { prisma, withSiteScope } from "@/lib/db";
import { registerExit, registerExternalEntry, resolveCheckpoint } from "@/lib/access/service";
import { verifyAuditChainJob } from "@/lib/security/audit-chain";
import { buildSignedAuditExport } from "@/lib/security/audit-export";
import type { CurrentUser } from "@/lib/auth/session";

let guard: CurrentUser;
let cpId: string;
let siteId: string;
let closedId: string;
let role: string;

const DENIED = /permission denied|solo inserción|inmutable|no se modifica|no se eliminan|TRUNCATE no permitido|must be owner/;

beforeAll(async () => {
  role = await appDbRole(prisma);
  guard = await loadUser("guardia.mxl1");
  cpId = guard.checkpointIds[0]!;
  siteId = (await resolveCheckpoint(guard, cpId)).siteId;
  const ine = await prisma.identificationType.findUniqueOrThrow({ where: { code: "INE" } });
  const host = await prisma.employee.findFirstOrThrow({ where: { siteId, status: "ACTIVE", deletedAt: null } });
  const badge = await prisma.badge.findFirstOrThrow({ where: { siteId, status: "AVAILABLE", type: "VISITOR", deletedAt: null } });
  const r = await registerExternalEntry(guard, {
    clientId: randomUUID(), checkpointId: cpId, personType: "VISITOR", fullName: `Integridad ${randomUUID().slice(0, 6)}`,
    idTypeId: ine.id, idNumber: `SEC${Date.now()}`, companyName: "Pruebas", hostEmployeeId: host.id, reasonText: "Prueba",
    authorizedBy: "Anfitrión", badgeId: badge.id, items: [], personPhoto: PNG, idPhoto: PNG, signature: PNG, privacyAccepted: true,
  });
  if (r.status !== "ok") throw new Error("entrada");
  await registerExit(guard, { checkpointId: cpId, recordId: r.recordId, badgeReturned: true, verifiedItemIds: [], exitNotes: null });
  closedId = r.recordId;
});

describe("rol de la aplicación (mínimo privilegio)", () => {
  it("la app no corre con el rol dueño del esquema", async () => {
    expect(role).toBe("sca_app");
    const [r] = (await prisma.$queryRaw`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`) as { rolsuper: boolean; rolbypassrls: boolean }[];
    expect(r).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("no puede vaciar, alterar ni borrar la bitácora, ni desactivar sus triggers", async () => {
    const row = await prisma.auditLog.findFirstOrThrow({ orderBy: { id: "desc" } });
    await expect(prisma.$executeRawUnsafe(`TRUNCATE audit_logs`)).rejects.toThrow(DENIED);
    await expect(prisma.$executeRaw`UPDATE audit_logs SET action = 'X' WHERE id = ${row.id}`).rejects.toThrow(DENIED);
    await expect(prisma.$executeRaw`DELETE FROM audit_logs WHERE id = ${row.id}`).rejects.toThrow(DENIED);
    await expect(prisma.$executeRawUnsafe(`ALTER TABLE audit_logs DISABLE TRIGGER USER`)).rejects.toThrow(DENIED);
    await expect(prisma.$executeRawUnsafe(`DROP TRIGGER audit_logs_no_update_delete ON audit_logs`)).rejects.toThrow(DENIED);
  });

  it("D-055: los roles se derivan del nombre de la base (instancia compartida entre clientes)", async () => {
    const rows = (await prisma.$queryRaw`SELECT sca_role('app') AS app, sca_role('readonly') AS ro, sca_role('backup') AS bk, current_database() AS db`) as { app: string; ro: string; bk: string; db: string }[];
    const r = rows[0]!;
    expect(r).toEqual({ app: `${r.db}_app`, ro: `${r.db}_readonly`, bk: `${r.db}_backup`, db: r.db });
    expect(r.app).toBe(role); // en la base "sca" sigue siendo sca_app
    const [p] = (await prisma.$queryRaw`SELECT has_table_privilege(sca_role('app'), 'audit_logs', 'UPDATE') AS upd, has_table_privilege(sca_role('app'), 'backup_runs', 'INSERT') AS ins`) as { upd: boolean; ins: boolean }[];
    expect(p).toEqual({ upd: false, ins: false });
  });

  it("el dueño tampoco puede vaciar la bitácora sin desactivar triggers (deja rastro de DDL)", async () => {
    const c = await ownerClient();
    try {
      await c.query("BEGIN");
      await expect(c.query("TRUNCATE audit_logs")).rejects.toThrow(/TRUNCATE no permitido/);
    } finally {
      await c.query("ROLLBACK");
      await c.end();
    }
  });
});

describe("registros cerrados, sellos y evidencia CTPAT inmutables", () => {
  it("un registro cerrado no se puede editar ni borrar directamente", async () => {
    await expect(prisma.accessRecord.update({ where: { id: closedId }, data: { exitAt: new Date(Date.now() - 3600_000) } })).rejects.toThrow(DENIED);
    await expect(prisma.accessRecord.update({ where: { id: closedId }, data: { fullNameSnapshot: "Otra persona" } })).rejects.toThrow(DENIED);
    await expect(prisma.$executeRaw`DELETE FROM access_records WHERE id = ${closedId}`).rejects.toThrow(DENIED);
  });

  it("indicar una enmienda inexistente o no aprobada no habilita el cambio", async () => {
    const pending = await prisma.recordAmendment.create({
      data: { entityType: "AccessRecord", entityId: closedId, changes: {}, justification: "Prueba de seguridad", requestedById: guard.id },
    });
    for (const fake of ["no-existe", pending.id]) {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('sca.amendment_id', ${fake}, true)`;
          await tx.accessRecord.update({ where: { id: closedId }, data: { notes: "alterado" } });
        }),
      ).rejects.toThrow(DENIED);
    }
    // Quien solicita no puede autorizar su propia enmienda, ni con SQL directo
    await expect(prisma.recordAmendment.update({ where: { id: pending.id }, data: { status: "APPROVED", reviewedById: guard.id, reviewedAt: new Date() } })).rejects.toThrow(/quien solicita/);
  });

  it("la anonimización (retención/ARCO) sí está permitida y solo hacia datos vacíos", async () => {
    await expect(prisma.accessRecord.update({ where: { id: closedId }, data: { idNumber: "CAMBIADO" } })).rejects.toThrow(DENIED);
    await prisma.accessRecord.update({ where: { id: closedId }, data: { fullNameSnapshot: "Persona anonimizada", idNumber: null } });
  });

  it("los sellos y las autorizaciones de excepción no se pueden modificar ni borrar", async () => {
    const seal = await prisma.seal.findFirstOrThrow();
    await expect(prisma.seal.update({ where: { id: seal.id }, data: { number: "000000" } })).rejects.toThrow(DENIED);
    await expect(prisma.$executeRaw`DELETE FROM seals WHERE id = ${seal.id}`).rejects.toThrow(DENIED);
    const auth = await prisma.exceptionAuthorization.findFirst();
    if (auth) await expect(prisma.exceptionAuthorization.update({ where: { id: auth.id }, data: { justification: "x" } })).rejects.toThrow(DENIED);
  });
});

describe("Row-Level Security por sitio (segunda capa)", () => {
  it("con alcance de un sitio, la BD oculta los registros de otros sitios aunque la consulta no filtre", async () => {
    const other = await prisma.site.findFirstOrThrow({ where: { id: { not: siteId } } });
    const totalOther = await prisma.accessRecord.count({ where: { siteId: other.id } });
    expect(totalOther).toBeGreaterThan(0);
    const scoped = await withSiteScope([siteId], async () => ({
      other: await prisma.accessRecord.count({ where: { siteId: other.id } }),
      all: await prisma.accessRecord.count(),
      own: await prisma.accessRecord.count({ where: { siteId } }),
      alerts: await prisma.alert.count({ where: { siteId: other.id } }),
      raw: (await prisma.$queryRaw`SELECT count(*)::int AS n FROM access_records WHERE "siteId" = ${other.id}`) as { n: number }[],
    }));
    expect(scoped.other).toBe(0);
    expect(scoped.alerts).toBe(0);
    expect(scoped.raw[0]!.n).toBe(0);
    expect(scoped.all).toBe(scoped.own);
  });

  it("SEC-030: las evidencias de otro sitio tampoco se ven ni se escriben con alcance de un sitio", async () => {
    const other = await prisma.site.findFirstOrThrow({ where: { id: { not: siteId } } });
    const key = `prueba-rls/${Date.now()}.jpg`;
    const foreign = await prisma.evidence.create({
      data: { kind: "PERSON_PHOTO", entityType: "AccessRecord", entityId: "prueba-rls", objectKey: key, mimeType: "image/jpeg", sizeBytes: 1, sha256: "0".repeat(64), siteId: other.id },
    });
    const scoped = await withSiteScope([siteId], async () => ({
      byId: await prisma.evidence.findUnique({ where: { id: foreign!.id } }),
      raw: (await prisma.$queryRaw`SELECT count(*)::int AS n FROM evidences WHERE "siteId" = ${other.id}`) as { n: number }[],
      upd: await prisma.evidence.updateMany({ where: { id: foreign!.id }, data: { purgedAt: new Date() } }),
    }));
    expect(scoped.byId).toBeNull();
    expect(scoped.raw[0]!.n).toBe(0);
    expect(scoped.upd.count).toBe(0);
    expect((await prisma.evidence.findUniqueOrThrow({ where: { id: foreign!.id } })).purgedAt).toBeNull();
    expect(await withSiteScope([other.id], () => prisma.evidence.count({ where: { id: foreign!.id } }))).toBe(1);
    await prisma.evidence.update({ where: { id: foreign!.id }, data: { purgedAt: new Date() } });
  });

  it("con alcance de un sitio no se pueden escribir filas de otro sitio", async () => {
    const other = await prisma.site.findFirstOrThrow({ where: { id: { not: siteId } } });
    const rec = await prisma.accessRecord.findFirstOrThrow({ where: { siteId: other.id, status: "OPEN" } });
    const n = await withSiteScope([siteId], () => prisma.accessRecord.updateMany({ where: { id: rec.id }, data: { notes: "cruce" } }));
    expect(n.count).toBe(0);
  });

  it("un usuario sin sitios no ve nada", async () => {
    expect(await withSiteScope([], () => prisma.accessRecord.count())).toBe(0);
  });
});

describe("verificación de la cadena y exportación firmada", () => {
  let tampered: { id: bigint; action: string } | null = null;
  afterAll(async () => {
    if (!tampered) return;
    const c = await ownerClient();
    await c.query("ALTER TABLE audit_logs DISABLE TRIGGER USER");
    await c.query("UPDATE audit_logs SET action = $1 WHERE id = $2", [tampered.action, tampered.id.toString()]);
    await c.query("ALTER TABLE audit_logs ENABLE TRIGGER USER");
    await c.end();
    await prisma.securityAlert.deleteMany({ where: { type: "AUDIT_CHAIN_BROKEN", dedupeKey: `audit-chain:${tampered.id}` } });
  });

  it("la exportación firmada se verifica sin secretos y detecta cualquier cambio", async () => {
    const doc = await buildSignedAuditExport(new Date(Date.now() - 86_400_000), new Date(Date.now() + 60_000), "prueba");
    expect(doc.filas.length).toBeGreaterThan(0);
    const dir = mkdtempSync(path.join(tmpdir(), "sca-bitacora-"));
    const script = path.resolve("scripts/verificar-bitacora.mjs");
    const run = (name: string, content: unknown) => {
      const f = path.join(dir, name);
      writeFileSync(f, JSON.stringify(content));
      try {
        execFileSync(process.execPath, [script, f], { stdio: "pipe" });
        return 0;
      } catch (e) {
        return (e as { status: number }).status;
      }
    };
    expect(run("ok.json", doc)).toBe(0);
    const altered = structuredClone(doc);
    altered.filas[0]!.action = "ALTERADO";
    expect(run("fila-alterada.json", altered)).toBe(1);
    const removed = structuredClone(doc);
    removed.filas.splice(0, 1);
    expect(run("fila-eliminada.json", removed)).toBe(1);
    expect(run("manifiesto-alterado.json", { ...doc, manifiesto: { ...doc.manifiesto, filas: doc.manifiesto.filas + 1 } })).toBe(1);
  });

  it("la verificación periódica detecta una alteración hecha con privilegios de dueño y alerta", async () => {
    await prisma.systemSetting.deleteMany({ where: { key: "audit.chainCheckpoint" } });
    expect((await verifyAuditChainJob()).ok).toBe(true);
    const last = await prisma.auditLog.findFirstOrThrow({ orderBy: { id: "desc" } });
    const c = await ownerClient();
    await c.query("ALTER TABLE audit_logs DISABLE TRIGGER USER");
    await c.query("UPDATE audit_logs SET action = 'LOGIN' WHERE id = $1", [last.id.toString()]);
    await c.query("ALTER TABLE audit_logs ENABLE TRIGGER USER");
    await c.end();
    tampered = { id: last.id, action: last.action };
    const r = await verifyAuditChainJob();
    expect(r.ok).toBe(false);
    expect(r.brokenAtId).toBe(last.id.toString());
    expect(await prisma.securityAlert.count({ where: { type: "AUDIT_CHAIN_BROKEN", acknowledgedAt: null } })).toBeGreaterThan(0);
  });

});
