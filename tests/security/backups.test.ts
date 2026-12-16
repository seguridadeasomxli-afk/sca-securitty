import "./helpers";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BackupRun } from "@prisma/client";
import { prisma } from "@/lib/db";
import { backupIssues, checkBackupsJob, type BackupStatus } from "@/lib/security/backup-monitor";
import { ownerClient } from "./helpers";

/** SEC-018: bitácora de respaldos inmutable, rol de respaldo sin escritura y alertas de respaldo. */
const BACKUP_URL = (process.env.DATABASE_URL ?? "").replace(/\/\/[^@]+@/, "//sca_backup:sca_backup_dev@").replace(/\?schema=public$/, "");
const ids: string[] = [];
let owner: pg.Client;

const run = (over: Partial<BackupRun>): BackupRun =>
  ({ id: "x", kind: "DATABASE", status: "OK", startedAt: new Date(), finishedAt: new Date(), file: null, sizeBytes: null, sha256: null, encrypted: true, offsite: false, details: {}, ...over }) as BackupRun;
const status = (over: Partial<BackupStatus>): BackupStatus => ({ monitored: true, lastDatabase: null, lastDatabaseOk: null, lastEvidenceOk: null, lastRestore: null, lastRestoreOk: null, ...over });
const ago = (min: number) => new Date(Date.now() - min * 60_000);
const keys = (s: BackupStatus, prod = true, uptime = 10) => backupIssues(s, new Date(), uptime, prod).map((i) => i.key).sort();

async function insertRun(kind: string, st: string, finishedAt: Date, extra: { encrypted?: boolean; offsite?: boolean; details?: object } = {}) {
  const id = `bkp_test_${randomBytes(6).toString("hex")}`;
  ids.push(id);
  await owner.query(
    `INSERT INTO backup_runs (id, kind, status, "startedAt", "finishedAt", encrypted, offsite, details) VALUES ($1, $2::"BackupRunKind", $3::"BackupRunStatus", $4, $4, $5, $6, $7)`,
    [id, kind, st, finishedAt, extra.encrypted ?? true, extra.offsite ?? false, JSON.stringify(extra.details ?? {})],
  );
  return id;
}

beforeAll(async () => {
  owner = await ownerClient();
});

afterAll(async () => {
  // Inmutable incluso para el dueño: se quita el trigger solo para limpiar las filas de prueba
  if (ids.length) {
    await owner.query(`ALTER TABLE backup_runs DISABLE TRIGGER backup_runs_immutable`);
    await owner.query(`DELETE FROM backup_runs WHERE id = ANY($1)`, [ids]);
    await owner.query(`ALTER TABLE backup_runs ENABLE TRIGGER backup_runs_immutable`);
  }
  await prisma.securityAlert.updateMany({ where: { dedupeKey: { startsWith: "backup:" }, acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
  await owner.end();
});

describe("reglas de alerta de respaldos (SEC-018)", () => {
  it("todo al día: sin alertas", () => {
    expect(keys(status({ lastDatabase: run({}), lastDatabaseOk: run({ offsite: true, details: { offsiteConfigured: true } }), lastRestore: run({ kind: "RESTORE_TEST" }), lastRestoreOk: run({ kind: "RESTORE_TEST" }) }))).toEqual([]);
  });
  it("respaldo viejo (más de 2.5 h), fallido, sin copia fuera de sitio o sin cifrar en producción", () => {
    const old = run({ finishedAt: ago(200) });
    expect(keys(status({ lastDatabase: old, lastDatabaseOk: old, lastRestoreOk: run({}) }))).toEqual(["backup:stale"]);
    expect(keys(status({ lastDatabase: run({ status: "FAILED", details: { error: "x" } }), lastDatabaseOk: run({ finishedAt: ago(70) }), lastRestoreOk: run({}) }))).toEqual(["backup:failed"]);
    expect(keys(status({ lastDatabaseOk: run({ details: { offsiteConfigured: true } }), lastRestoreOk: run({}) }))).toEqual(["backup:offsite"]);
    expect(keys(status({ lastDatabaseOk: run({ encrypted: false }), lastRestoreOk: run({}) }))).toEqual(["backup:plaintext"]);
    expect(keys(status({ lastDatabaseOk: run({ encrypted: false }), lastRestoreOk: run({}) }), false)).toEqual([]);
  });
  it("prueba de restauración fallida o vencida (35 días)", () => {
    const ok = run({});
    expect(keys(status({ lastDatabaseOk: ok, lastRestore: run({ kind: "RESTORE_TEST", status: "FAILED" }), lastRestoreOk: run({ finishedAt: ago(60 * 24 * 10) }) }))).toEqual(["backup:restore-failed"]);
    expect(keys(status({ lastDatabaseOk: ok, lastRestoreOk: run({ finishedAt: ago(60 * 24 * 36) }) }))).toEqual(["backup:restore-overdue"]);
    expect(keys(status({ lastDatabaseOk: ok }), true, 60 * 24 * 40)).toEqual(["backup:restore-overdue"]);
  });
  it("recién desplegado no alerta; producción sin ningún respaldo tras 2.5 h sí", () => {
    expect(keys(status({}), true, 10)).toEqual([]);
    expect(keys(status({}), true, 200)).toEqual(["backup:stale"]);
    expect(keys(status({ monitored: false }), false, 99999)).toEqual([]);
  });
});

describe("bitácora backup_runs y rol de respaldo (SEC-018)", () => {
  it("ataque: la app (sca_app) no puede fingir un respaldo exitoso ni borrar fallos", async () => {
    await expect(prisma.$executeRawUnsafe(`INSERT INTO backup_runs (id, kind, status, "startedAt", "finishedAt") VALUES ('fake', 'DATABASE', 'OK', now(), now())`)).rejects.toThrow(/permission denied/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM backup_runs`)).rejects.toThrow(/permission denied/);
    await expect(prisma.$executeRawUnsafe(`UPDATE backup_runs SET status = 'OK'`)).rejects.toThrow(/permission denied/);
  });

  it("ataque: ni el dueño puede reescribir una corrida (trigger de inmutabilidad)", async () => {
    const id = await insertRun("DATABASE", "FAILED", new Date());
    await expect(owner.query(`UPDATE backup_runs SET status = 'OK' WHERE id = $1`, [id])).rejects.toThrow(/inmutable|immutable|no se permite/i);
  });

  it("sca_backup lee todo pese a FORCE RLS, solo inserta en backup_runs y no puede modificar datos", async () => {
    const c = new pg.Client({ connectionString: BACKUP_URL });
    await c.connect();
    try {
      // pg_dump trabaja con row_security=off: con FORCE RLS el dueño falla (los respaldos se
      // perdían en silencio); el rol de respaldo (BYPASSRLS) lee todas las filas
      await c.query("SET row_security = off");
      const n = await c.query(`SELECT count(*)::int AS n FROM access_records`);
      expect(n.rows[0].n).toBeGreaterThan(0);
      await owner.query("SET row_security = off");
      await expect(owner.query(`SELECT count(*) FROM access_records`)).rejects.toThrow(/row-level security/);
      await owner.query("RESET row_security");
      await expect(c.query(`UPDATE users SET name = name WHERE false`)).rejects.toThrow(/read-only/);
      await expect(c.query(`BEGIN READ WRITE; DELETE FROM users WHERE false`)).rejects.toThrow(/permission denied/);
      await c.query("ROLLBACK");
      await expect(c.query(`BEGIN READ WRITE; CREATE TABLE x (i int)`)).rejects.toThrow(/permission denied/);
      await c.query("ROLLBACK");
      const id = `bkp_test_${randomBytes(6).toString("hex")}`;
      ids.push(id);
      await c.query(`BEGIN READ WRITE; INSERT INTO backup_runs (id, kind, status, "startedAt", "finishedAt") VALUES ($1, 'DATABASE', 'OK', now(), now()); COMMIT`.replace("$1", `'${id}'`));
      await expect(c.query(`BEGIN READ WRITE; DELETE FROM backup_runs WHERE id = '${id}'`)).rejects.toThrow(/permission denied/);
      await c.query("ROLLBACK");
    } finally {
      await c.end();
    }
  });

  it("un respaldo fallido genera alerta de seguridad BACKUP_FAILED", async () => {
    await prisma.securityAlert.updateMany({ where: { dedupeKey: "backup:failed", acknowledgedAt: null }, data: { acknowledgedAt: new Date() } });
    await insertRun("DATABASE", "OK", ago(30));
    await insertRun("DATABASE", "FAILED", new Date(), { details: { error: "pg_dump terminó con 1" } });
    const r = await checkBackupsJob();
    expect(r.monitored).toBe(true);
    const alert = await prisma.securityAlert.findFirst({ where: { type: "BACKUP_FAILED", dedupeKey: "backup:failed", acknowledgedAt: null } });
    expect(alert?.title).toContain("pg_dump terminó con 1");
  });
});
