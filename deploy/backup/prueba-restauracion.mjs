// Prueba de restauración automatizada (SEC-018, D-S26): toma el respaldo más reciente, verifica su
// hash contra el manifiesto (y la copia fuera de sitio con su retención), lo descifra y lo restaura
// en un PostgreSQL temporal dentro del contenedor, compara tablas y filas, mide el tiempo (RTO) y
// deja un reporte en BACKUP_DIR/pruebas. Necesita la identidad age (BACKUP_RESTORE_IDENTITY_FILE).
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { CONFIG, localDumps, log, newId, openDecrypted, recordRun, run, runText, sha256File, stamp, tableCounts, writeState } from "./lib.mjs";
import { s3Config, verifyRemote } from "./s3.mjs";

const PORT = "54329";

async function startTempCluster(base) {
  const data = join(base, "data");
  const sock = join(base, "sock");
  await fs.mkdir(sock, { recursive: true });
  await runText("initdb", ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--no-sync", "--no-instructions"]);
  await runText("pg_ctl", ["-D", data, "-w", "-t", "60", "-l", join(base, "pg.log"), "-o", `-c listen_addresses= -k ${sock} -p ${PORT} -c fsync=off -c full_page_writes=off`, "start"]);
  const conn = ["-h", sock, "-p", PORT, "-U", "postgres"];
  const stop = () => runText("pg_ctl", ["-D", data, "-m", "immediate", "stop"]).catch(() => undefined);
  return { conn, stop };
}

export async function restoreTest({ file, force = false } = {}) {
  const startedAt = new Date();
  const id = newId();
  const report = { id, startedAt: startedAt.toISOString(), checks: [], file: null };
  const check = (name, ok, detail = "") => report.checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  const base = join(CONFIG.workDir, `restauracion-${stamp(startedAt)}`);
  let cluster = null;
  let ok = false;
  try {
    const identityFile = CONFIG.restoreIdentityFile;
    if (!identityFile) throw new Error("Falta BACKUP_RESTORE_IDENTITY_FILE (identidad age para descifrar)");
    const identity = (await fs.readFile(identityFile, "utf8")).split("\n").find((l) => l.startsWith("AGE-SECRET-KEY-"));
    const target = file ?? (await localDumps())[0];
    if (!target) throw new Error("No hay respaldos locales para probar");
    report.file = target.split("/").pop();
    if (target.endsWith(".age") && !identity) throw new Error("El archivo de identidad no contiene una llave AGE-SECRET-KEY-");

    const manifest = JSON.parse(await fs.readFile(`${target}.json`, "utf8"));
    const sha = await sha256File(target);
    check("Integridad: SHA-256 igual al del manifiesto", sha === manifest.sha256, sha.slice(0, 16));
    check("Respaldo cifrado (age)", manifest.encrypted === true, manifest.encrypted ? "sí" : "NO");
    const ageMin = (startedAt - new Date(manifest.createdAt)) / 60_000;
    report.backupCreatedAt = manifest.createdAt;
    check("Antigüedad del respaldo dentro del RPO (≤ 2 intervalos)", ageMin <= CONFIG.intervalMinutes * 2 || force, `${ageMin.toFixed(0)} min`);

    const s3 = s3Config();
    if (s3 && manifest.remoteKey) {
      try {
        const r = await verifyRemote(s3, manifest.remoteKey, manifest.sizeBytes);
        check("Copia fuera de sitio existe con el mismo tamaño", r.exists && r.sizeOk, manifest.remoteKey);
        check("Copia fuera de sitio bajo retención (Object Lock)", r.locked, `${r.mode ?? "sin modo"} hasta ${r.retainUntil ?? "—"}`);
      } catch (err) {
        check("Copia fuera de sitio accesible", false, String(err?.message ?? err));
      }
    } else if (s3) {
      check("Copia fuera de sitio registrada en el manifiesto", false, "el respaldo no se subió");
    }

    await fs.rm(base, { recursive: true, force: true });
    await fs.mkdir(base, { recursive: true });
    cluster = await startTempCluster(base);
    await runText("createdb", [...cluster.conn, "sca"]);
    const t0 = Date.now();
    const restore = run("pg_restore", [...cluster.conn, "-d", "sca", "--no-owner", "--no-acl", "--exit-on-error"], { stdio: ["pipe", "pipe", "pipe"] });
    await pipeline(await openDecrypted(target, identity ?? ""), restore.proc.stdin);
    const { code, stderr } = await restore.done;
    const restoreSeconds = (Date.now() - t0) / 1000;
    check("Descifrado y pg_restore sin errores", code === 0, code === 0 ? `${restoreSeconds.toFixed(1)} s` : stderr.trim().slice(-300));
    report.restoreSeconds = restoreSeconds;

    const restored = await tableCounts([...cluster.conn, "-d", "sca"]);
    const expected = manifest.counts ?? {};
    const missing = Object.keys(expected).filter((t) => !(t in restored));
    check("Todas las tablas del manifiesto existen", missing.length === 0, missing.length ? missing.join(", ") : `${Object.keys(restored).length} tablas`);
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const [tExp, tRes] = [total(expected), total(restored)];
    check("Filas restauradas ≥ 99 % de las contadas al respaldar", tRes >= tExp * 0.99, `${tRes} de ${tExp}`);
    if ("audit_logs" in expected) {
      check("Bitácora de auditoría completa", (restored.audit_logs ?? 0) >= expected.audit_logs, `${restored.audit_logs ?? 0} ≥ ${expected.audit_logs}`);
    }
    const diffs = Object.keys(expected).filter((t) => restored[t] !== expected[t]).map((t) => `${t}: ${expected[t]}→${restored[t] ?? "falta"}`);
    report.differences = diffs;
    report.tables = Object.keys(restored).length;
    report.rows = tRes;
    ok = report.checks.every((c) => c.ok);
  } catch (err) {
    check("Prueba completada", false, String(err?.message ?? err));
    ok = false;
  } finally {
    if (cluster) await cluster.stop();
    await fs.rm(base, { recursive: true, force: true }).catch(() => undefined);
  }

  const finishedAt = new Date();
  report.finishedAt = finishedAt.toISOString();
  report.ok = ok;
  report.totalSeconds = (finishedAt - startedAt) / 1000;
  const outDir = join(CONFIG.dir, "pruebas");
  await fs.mkdir(outDir, { recursive: true });
  const name = `restauracion-${stamp(startedAt)}`;
  await fs.writeFile(join(outDir, `${name}.json`), JSON.stringify(report, null, 2));
  await fs.writeFile(join(outDir, `${name}.md`), toMarkdown(report));
  await recordRun({ id, kind: "RESTORE_TEST", status: ok ? "OK" : "FAILED", startedAt, finishedAt, file: report.file, details: { checks: report.checks, restoreSeconds: report.restoreSeconds ?? null, tables: report.tables ?? null, rows: report.rows ?? null } });
  await writeState({ lastRestoreTest: finishedAt.toISOString(), lastRestoreOk: ok });
  log(ok ? "info" : "error", ok ? "backup.restore_test_ok" : "backup.restore_test_failed", { file: report.file, seconds: report.totalSeconds, failed: report.checks.filter((c) => !c.ok).map((c) => c.name) });
  return ok;
}

export function toMarkdown(r) {
  const lines = [
    "# Prueba de restauración de respaldo (SEC-018)",
    "",
    `- Fecha: ${r.startedAt}`,
    `- Respaldo: \`${r.file ?? "—"}\` (creado ${r.backupCreatedAt ?? "—"})`,
    `- Tiempo de restauración (RTO medido): ${r.restoreSeconds != null ? `${r.restoreSeconds.toFixed(1)} s` : "—"} · total ${r.totalSeconds?.toFixed(1)} s`,
    `- Tablas: ${r.tables ?? "—"} · filas: ${r.rows ?? "—"}`,
    "",
    "| Control | Resultado | Detalle |",
    "|---|---|---|",
    ...r.checks.map((c) => `| ${c.name} | ${c.ok ? "OK" : "**FALLA**"} | ${c.detail.replace(/\|/g, "/")} |`),
    "",
    r.differences?.length ? `Diferencias de conteo (escrituras entre el conteo y la instantánea): ${r.differences.slice(0, 20).join("; ")}` : "Sin diferencias de conteo.",
    "",
    `**Resultado: ${r.ok ? "restauración verificada" : "FALLÓ"}.**`,
    "",
  ];
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  restoreTest({ file: process.argv[2], force: true }).then((ok) => process.exit(ok ? 0 : 1));
}
