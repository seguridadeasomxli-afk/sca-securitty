// Servicio de respaldos (SEC-018, D-S26). Corre en el contenedor `backup` con el rol sca_backup.
//   node respaldo.mjs              ciclo continuo (BD cada BACKUP_INTERVAL_MINUTES, por omisión 60)
//   node respaldo.mjs --una-vez    un ciclo y termina (código 1 si falla la BD)
//   node respaldo.mjs --prueba     solo la prueba de restauración
// Cada respaldo: pg_dump → cifrado age (llaves públicas) → archivo local atómico + manifiesto →
// copia a S3 con Object Lock (si está configurado) → registro en backup_runs.
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { CONFIG, assertEncryptionConfigured, log, newId, pruneLocal, readState, recordRun, run, stamp, tableCounts, writeEncrypted, writeState } from "./lib.mjs";
import { restoreTest } from "./prueba-restauracion.mjs";
import { s3Config, uploadLocked } from "./s3.mjs";

const s3 = s3Config();

async function offsite(path, manifestPath, kind) {
  if (!s3) return { offsite: false, details: { offsiteConfigured: false } };
  try {
    const main = await uploadLocked(s3, path, kind);
    if (manifestPath) await uploadLocked(s3, manifestPath, kind);
    return { offsite: true, details: { offsiteConfigured: true, remoteKey: main.key, retainUntil: main.retainUntil, lockMode: s3.lockMode } };
  } catch (err) {
    log("error", "backup.offsite_failed", { kind, err: String(err?.message ?? err) });
    return { offsite: false, details: { offsiteConfigured: true, offsiteError: String(err?.message ?? err).slice(0, 300) } };
  }
}

export async function backupDatabase() {
  const startedAt = new Date();
  const id = newId();
  const ext = assertEncryptionConfigured() ? ".dump.age" : ".dump";
  const file = join(CONFIG.dir, "db", `sca-${stamp(startedAt)}${ext}`);
  try {
    const counts = await tableCounts();
    const dump = run("pg_dump", ["--format=custom", "--no-password", ...(process.env.BACKUP_PG_DUMP_ROW_SECURITY === "true" ? ["--enable-row-security"] : [])]);
    const written = await writeEncrypted(dump.stdout, file);
    const { code, stderr } = await dump.done;
    if (code !== 0) {
      await fs.rm(file, { force: true });
      throw new Error(`pg_dump terminó con ${code}: ${stderr.trim().split("\n").slice(-2).join(" | ")}`);
    }
    const manifest = { id, createdAt: startedAt.toISOString(), file: file.split("/").pop(), sha256: written.sha256, sizeBytes: written.size, encrypted: written.encrypted, counts };
    const manifestPath = `${file}.json`;
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
    const off = await offsite(file, manifestPath, "db");
    if (off.offsite) await fs.writeFile(manifestPath, JSON.stringify({ ...manifest, remoteKey: off.details.remoteKey, retainUntil: off.details.retainUntil }, null, 2));
    const finishedAt = new Date();
    const tables = Object.keys(counts).length;
    await recordRun({ id, kind: "DATABASE", status: "OK", startedAt, finishedAt, file, sizeBytes: written.size, sha256: written.sha256, encrypted: written.encrypted, offsite: off.offsite, details: { tables, rows: Object.values(counts).reduce((a, b) => a + b, 0), seconds: (finishedAt - startedAt) / 1000, ...off.details } });
    await writeState({ lastDatabaseOk: finishedAt.toISOString(), lastDatabaseFile: file, consecutiveFailures: 0 });
    log("info", "backup.database_ok", { file, sizeBytes: written.size, encrypted: written.encrypted, offsite: off.offsite, tables });
    return true;
  } catch (err) {
    const finishedAt = new Date();
    const st = await readState();
    await writeState({ lastDatabaseError: finishedAt.toISOString(), consecutiveFailures: (st.consecutiveFailures ?? 0) + 1 });
    await recordRun({ id, kind: "DATABASE", status: "FAILED", startedAt, finishedAt, details: { error: String(err?.message ?? err).slice(0, 500) } });
    log("error", "backup.database_failed", { err: String(err?.message ?? err) });
    return false;
  }
}

export async function backupEvidence() {
  if (!CONFIG.evidenceDir) return null;
  const startedAt = new Date();
  const id = newId();
  const ext = assertEncryptionConfigured() ? ".tar.age" : ".tar";
  const file = join(CONFIG.dir, "evidencias", `evidencias-${stamp(startedAt)}${ext}`);
  try {
    // Las imágenes ya vienen comprimidas: tar sin gzip
    const tar = run("tar", ["-C", CONFIG.evidenceDir, "-cf", "-", "."]);
    const written = await writeEncrypted(tar.stdout, file);
    const { code, stderr } = await tar.done;
    if (code !== 0) {
      await fs.rm(file, { force: true });
      throw new Error(`tar terminó con ${code}: ${stderr.trim().slice(-200)}`);
    }
    const off = await offsite(file, null, "evidencias");
    const finishedAt = new Date();
    await recordRun({ id, kind: "EVIDENCE", status: "OK", startedAt, finishedAt, file, sizeBytes: written.size, sha256: written.sha256, encrypted: written.encrypted, offsite: off.offsite, details: off.details });
    await writeState({ lastEvidenceOk: finishedAt.toISOString() });
    log("info", "backup.evidence_ok", { file, sizeBytes: written.size, offsite: off.offsite });
    return true;
  } catch (err) {
    await recordRun({ id, kind: "EVIDENCE", status: "FAILED", startedAt, finishedAt: new Date(), details: { error: String(err?.message ?? err).slice(0, 500) } });
    log("error", "backup.evidence_failed", { err: String(err?.message ?? err) });
    return false;
  }
}

/**
 * En plataformas sin archivos de secretos (ECS) la identidad DE PRUEBA llega en
 * BACKUP_RESTORE_IDENTITY: se escribe a un archivo 0600 en el directorio de trabajo.
 */
export async function materializeRestoreIdentity(env = process.env, config = CONFIG) {
  const text = (env.BACKUP_RESTORE_IDENTITY ?? "").trim();
  if (!text || config.restoreIdentityFile) return config.restoreIdentityFile;
  if (!text.startsWith("AGE-SECRET-KEY-")) throw new Error("BACKUP_RESTORE_IDENTITY no es una identidad age");
  const file = join(config.workDir, "identidad-prueba.txt");
  await fs.writeFile(file, text + "\n", { mode: 0o600 });
  config.restoreIdentityFile = file;
  delete env.BACKUP_RESTORE_IDENTITY;
  return file;
}

/** La prueba automática solo corre si se montó una identidad age (secreto `respaldo_identidad`). */
async function hasRestoreIdentity() {
  if (!CONFIG.restoreIdentityFile) return false;
  const text = await fs.readFile(CONFIG.restoreIdentityFile, "utf8").catch(() => "");
  return text.includes("AGE-SECRET-KEY-");
}

const due = (iso, ms, now = Date.now()) => !iso || now - new Date(iso).getTime() >= ms;

export async function cycle() {
  const ok = await backupDatabase();
  const st = await readState();
  if (CONFIG.evidenceDir && due(st.lastEvidenceOk, CONFIG.evidenceEveryHours * 3_600_000 - 60_000)) await backupEvidence();
  if (ok && (await hasRestoreIdentity()) && due(st.lastRestoreTest, CONFIG.restoreEveryDays * 86_400_000)) {
    await restoreTest();
  }
  const removed = (await pruneLocal("db", CONFIG.keepDays)) + (await pruneLocal("evidencias", CONFIG.keepDays));
  if (removed) log("info", "backup.pruned", { removed, keepDays: CONFIG.keepDays });
  return ok;
}

async function main() {
  const args = process.argv.slice(2);
  assertEncryptionConfigured(); // falla al arrancar si producción no tiene cifrado
  await materializeRestoreIdentity();
  await writeState({ serviceStartedAt: new Date().toISOString(), intervalMinutes: CONFIG.intervalMinutes });
  if (args.includes("--prueba")) process.exit((await restoreTest({ force: true })) ? 0 : 1);
  if (args.includes("--una-vez")) process.exit((await cycle()) ? 0 : 1);
  const restore = await hasRestoreIdentity();
  log(restore ? "info" : "warn", "backup.started", { intervalMinutes: CONFIG.intervalMinutes, offsite: Boolean(s3), evidence: Boolean(CONFIG.evidenceDir), restoreTest: restore });
  for (;;) {
    await cycle();
    const ms = CONFIG.intervalMinutes * 60_000;
    await new Promise((r) => setTimeout(r, ms - (Date.now() % ms))); // alineado al intervalo
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    log("error", "backup.fatal", { err: String(err?.message ?? err) });
    process.exit(1);
  });
}
