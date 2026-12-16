// Copia fuera de sitio e inmutable (SEC-018, D-S26): S3 o compatible con Object Lock.
// El bucket debe crearse con Object Lock habilitado; cada objeto se sube con retención
// (COMPLIANCE por omisión: nadie puede borrarlo ni acortarla antes de la fecha, ni la cuenta raíz).
// Credencial del servidor: solo PutObject/PutObjectRetention/GetObject/GetObjectRetention/ListBucket,
// sin Delete (security/RESPALDOS.md).
import { createReadStream, promises as fs } from "node:fs";
import { basename } from "node:path";
import { GetObjectRetentionCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { env, num } from "./lib.mjs";

export function s3Config() {
  const bucket = env("BACKUP_S3_BUCKET", "");
  if (!bucket) return null;
  return {
    bucket,
    prefix: env("BACKUP_S3_PREFIX", "sca/").replace(/^\/+/, ""),
    lockMode: env("BACKUP_S3_LOCK_MODE", "COMPLIANCE").toUpperCase(),
    retentionDays: num("BACKUP_S3_RETENTION_DAYS", 35),
    client: new S3Client({
      region: env("BACKUP_S3_REGION", "us-east-1"),
      endpoint: env("BACKUP_S3_ENDPOINT", "") || undefined,
      forcePathStyle: env("BACKUP_S3_FORCE_PATH_STYLE", "") === "true",
      credentials:
        env("BACKUP_S3_ACCESS_KEY", "") && env("BACKUP_S3_SECRET_KEY", "")
          ? { accessKeyId: env("BACKUP_S3_ACCESS_KEY"), secretAccessKey: env("BACKUP_S3_SECRET_KEY") }
          : undefined,
      // Object Lock exige suma de verificación en cada PUT
      requestChecksumCalculation: "WHEN_SUPPORTED",
    }),
  };
}

/** Sube `path` con retención; devuelve la llave y la fecha de retención. */
export async function uploadLocked(cfg, path, kind, now = new Date()) {
  const key = `${cfg.prefix}${kind}/${basename(path)}`;
  const retainUntil = new Date(now.getTime() + cfg.retentionDays * 86_400_000);
  const { size } = await fs.stat(path);
  await cfg.client.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: createReadStream(path),
      ContentLength: size,
      ContentType: "application/octet-stream",
      ChecksumAlgorithm: "SHA256",
      ObjectLockMode: cfg.lockMode,
      ObjectLockRetainUntilDate: retainUntil,
      StorageClass: env("BACKUP_S3_STORAGE_CLASS", "") || undefined,
    }),
  );
  return { key, retainUntil: retainUntil.toISOString() };
}

/** Confirma que el objeto existe con el tamaño esperado y sigue bajo retención. */
export async function verifyRemote(cfg, key, expectedSize, now = new Date()) {
  const head = await cfg.client.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
  const ret = await cfg.client.send(new GetObjectRetentionCommand({ Bucket: cfg.bucket, Key: key }));
  const until = ret.Retention?.RetainUntilDate ? new Date(ret.Retention.RetainUntilDate) : null;
  return {
    exists: true,
    sizeOk: head.ContentLength === expectedSize,
    mode: ret.Retention?.Mode ?? null,
    retainUntil: until?.toISOString() ?? null,
    locked: Boolean(until && until > now),
  };
}

export async function latestRemote(cfg, kind) {
  const r = await cfg.client.send(new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: `${cfg.prefix}${kind}/` }));
  return (r.Contents ?? []).map((o) => o.Key).sort().reverse()[0] ?? null;
}
