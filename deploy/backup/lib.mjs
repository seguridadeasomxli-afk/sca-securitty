// Utilidades del servicio de respaldos (SEC-018, D-S26). Sin dependencias de la app.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as age from "age-encryption";

export const env = (k, d) => (process.env[k] ?? "").trim() || d;
export const num = (k, d) => {
  const n = Number(env(k, ""));
  return Number.isFinite(n) && n > 0 ? n : d;
};

export const CONFIG = {
  dir: env("BACKUP_DIR", "/backups"),
  intervalMinutes: num("BACKUP_INTERVAL_MINUTES", 60),
  keepDays: num("BACKUP_KEEP_DAYS", 7),
  evidenceDir: env("BACKUP_EVIDENCE_DIR", ""),
  evidenceEveryHours: num("BACKUP_EVIDENCE_EVERY_HOURS", 24),
  restoreEveryDays: num("BACKUP_RESTORE_EVERY_DAYS", 30),
  restoreIdentityFile: env("BACKUP_RESTORE_IDENTITY_FILE", ""),
  workDir: env("BACKUP_WORK_DIR", "/trabajo"),
  production: env("SCA_DEPLOYMENT", "") === "production",
  allowPlaintext: env("BACKUP_ALLOW_PLAINTEXT", "") === "true",
};

/** Una línea JSON por evento (mismo formato que la app, D-S22). */
export function log(level, event, fields = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, service: "backup", ...fields });
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(line + "\n");
}

export const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
export const newId = () => `bkp_${randomBytes(12).toString("base64url")}`;

/** Destinatarios age (llaves públicas). En el servidor nunca hay llave privada para cifrar. */
export function recipients() {
  return env("BACKUP_AGE_RECIPIENTS", "")
    .split(/[\s,]+/)
    .filter(Boolean);
}

/** Falla si no hay cifrado y no se permitió explícitamente en desarrollo. */
export function assertEncryptionConfigured() {
  const r = recipients();
  for (const k of r) if (!/^age1[0-9a-z]{50,}$/.test(k)) throw new Error(`Destinatario age inválido: ${k.slice(0, 12)}…`);
  if (r.length) return true;
  if (CONFIG.production || !CONFIG.allowPlaintext) {
    throw new Error("Define BACKUP_AGE_RECIPIENTS (llave pública age). Sin cifrado solo en desarrollo con BACKUP_ALLOW_PLAINTEXT=true.");
  }
  log("warn", "backup.plaintext", { message: "Respaldo SIN cifrar (solo desarrollo)" });
  return false;
}

/** Hash y tamaño de lo que pasa por el flujo. */
function hasher() {
  const h = createHash("sha256");
  let size = 0;
  const t = new Transform({
    transform(chunk, _enc, cb) {
      h.update(chunk);
      size += chunk.length;
      cb(null, chunk);
    },
  });
  return { t, result: () => ({ sha256: h.digest("hex"), size }) };
}

/**
 * Escribe `source` (Readable de Node) cifrado con age para los destinatarios en `outPath`
 * (atómico: .tmp y rename). Devuelve sha256 y tamaño del archivo cifrado.
 */
export async function writeEncrypted(source, outPath) {
  await fs.mkdir(dirname(outPath), { recursive: true });
  const tmp = `${outPath}.tmp`;
  const h = hasher();
  try {
    let stream = source;
    const r = recipients();
    if (r.length) {
      const e = new age.Encrypter();
      for (const k of r) e.addRecipient(k);
      stream = Readable.fromWeb(await e.encrypt(Readable.toWeb(source)));
    }
    await pipeline(stream, h.t, createWriteStream(tmp, { mode: 0o600 }));
    await fs.rename(tmp, outPath);
    return { ...h.result(), encrypted: r.length > 0 };
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

/** Descifra `inPath` con la identidad (llave privada) hacia un Readable. */
export async function openDecrypted(inPath, identity) {
  const src = createReadStream(inPath);
  if (!inPath.endsWith(".age")) return src;
  const d = new age.Decrypter();
  d.addIdentity(identity.trim());
  return Readable.fromWeb(await d.decrypt(Readable.toWeb(src)));
}

export async function sha256File(path) {
  const h = createHash("sha256");
  await pipeline(createReadStream(path), new Transform({ transform: (c, _e, cb) => (h.update(c), cb()) }));
  return h.digest("hex");
}

/** Proceso hijo con stdout como flujo; `done` resuelve con el código y stderr. */
export function run(cmd, args, opts = {}) {
  const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  let stderr = "";
  p.stderr.on("data", (c) => (stderr = (stderr + c).slice(-4000)));
  const done = new Promise((resolve) => p.on("close", (code) => resolve({ code, stderr })));
  return { stdout: p.stdout, done, proc: p };
}

/** Ejecuta y devuelve stdout completo; lanza si el código no es 0. */
export async function runText(cmd, args, opts = {}) {
  const r = run(cmd, args, opts);
  let out = "";
  r.stdout.on("data", (c) => (out += c));
  const { code, stderr } = await r.done;
  if (code !== 0) throw new Error(`${cmd} terminó con ${code}: ${stderr.trim().split("\n").slice(-3).join(" | ")}`);
  return out;
}

/** Conteo exacto de filas por tabla (una sola consulta). */
export const COUNT_SQL = `SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text::bigint
FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`;

export async function tableCounts(psqlArgs = [], extraEnv = {}) {
  const out = await runText("psql", [...psqlArgs, "-X", "-q", "-tA", "-F", "\t", "-c", COUNT_SQL], { env: { ...process.env, ...extraEnv } });
  return Object.fromEntries(
    out
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [t, c] = l.split("\t");
        return [t, Number(c)];
      }),
  );
}

/** Registra la corrida en backup_runs (rol sca_backup: solo INSERT). Nunca lanza. */
export async function recordRun(entry) {
  const sql = `BEGIN READ WRITE;
INSERT INTO backup_runs (id, kind, status, "startedAt", "finishedAt", file, "sizeBytes", sha256, encrypted, offsite, details)
VALUES (:'id', :'kind'::"BackupRunKind", :'status'::"BackupRunStatus", :'started'::timestamptz, :'finished'::timestamptz,
        NULLIF(:'file', ''), NULLIF(:'size', '')::bigint, NULLIF(:'sha', ''), :'enc'::boolean, :'off'::boolean, :'details'::jsonb);
COMMIT;`;
  const v = (k, val) => ["-v", `${k}=${val ?? ""}`];
  try {
    const r = run("psql", [
      "-X", "-q", "-v", "ON_ERROR_STOP=1",
      ...v("id", entry.id), ...v("kind", entry.kind), ...v("status", entry.status),
      ...v("started", entry.startedAt.toISOString()), ...v("finished", entry.finishedAt.toISOString()),
      ...v("file", entry.file ? basename(entry.file) : ""), ...v("size", entry.sizeBytes), ...v("sha", entry.sha256),
      ...v("enc", String(Boolean(entry.encrypted))), ...v("off", String(Boolean(entry.offsite))),
      ...v("details", JSON.stringify(entry.details ?? {})),
      "-f", "-",
    ], { stdio: ["pipe", "pipe", "pipe"] });
    r.proc.stdin.end(sql);
    const { code, stderr } = await r.done;
    if (code !== 0) log("error", "backup.record_failed", { kind: entry.kind, err: stderr.trim().slice(-300) });
  } catch (err) {
    log("error", "backup.record_failed", { kind: entry.kind, err: String(err) });
  }
}

/** Estado local (para el healthcheck y para saber cuándo tocan evidencias y la prueba). */
const STATE = () => join(CONFIG.dir, "estado.json");
export async function readState() {
  try {
    return JSON.parse(await fs.readFile(STATE(), "utf8"));
  } catch {
    return {};
  }
}
export async function writeState(patch) {
  const s = { ...(await readState()), ...patch };
  await fs.mkdir(CONFIG.dir, { recursive: true });
  await fs.writeFile(`${STATE()}.tmp`, JSON.stringify(s, null, 2));
  await fs.rename(`${STATE()}.tmp`, STATE());
  return s;
}

/** Borra archivos locales más viejos que `days` (la copia fuera de sitio conserva más). */
export async function pruneLocal(sub, days, now = Date.now()) {
  const dir = join(CONFIG.dir, sub);
  let removed = 0;
  for (const f of await fs.readdir(dir).catch(() => [])) {
    if (!/^sca-|^evidencias-/.test(f)) continue;
    const p = join(dir, f);
    const st = await fs.stat(p);
    if (now - st.mtimeMs > days * 86_400_000) {
      await fs.rm(p, { force: true });
      removed++;
    }
  }
  return removed;
}

/** Respaldos de BD locales, del más reciente al más viejo. */
export async function localDumps() {
  const dir = join(CONFIG.dir, "db");
  const files = (await fs.readdir(dir).catch(() => [])).filter((f) => /^sca-\d{8}T\d{6}Z\.dump(\.age)?$/.test(f));
  return files.sort().reverse().map((f) => join(dir, f));
}
