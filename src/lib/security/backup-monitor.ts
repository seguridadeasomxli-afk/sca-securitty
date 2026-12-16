import "server-only";
import type { BackupRun } from "@prisma/client";
import { prisma } from "@/lib/db";
import { log } from "@/lib/log";
import { raiseSecurityAlert } from "./alerts";

/**
 * Vigilancia de respaldos (SEC-018, D-S26). El servicio `backup` registra cada corrida en
 * `backup_runs`; aquí se alerta (correo + notificación, D-S22) si el último respaldo es viejo,
 * falló, no llegó a la copia fuera de sitio, salió sin cifrar en producción, o si la prueba de
 * restauración falló o lleva más de 35 días sin correr.
 */
export const BACKUP_LIMITS = {
  /** Minutos sin respaldo exitoso de BD antes de alertar (RPO 1 h + margen). */
  maxAgeMinutes: Number(process.env.BACKUP_MAX_AGE_MINUTES) || 150,
  /** Días máximos entre pruebas de restauración exitosas. */
  restoreMaxDays: 35,
};

export interface BackupStatus {
  monitored: boolean;
  lastDatabase: BackupRun | null;
  lastDatabaseOk: BackupRun | null;
  lastEvidenceOk: BackupRun | null;
  lastRestore: BackupRun | null;
  lastRestoreOk: BackupRun | null;
}

const production = () => process.env.SCA_DEPLOYMENT === "production";

export async function backupStatus(): Promise<BackupStatus> {
  const [lastDatabase, lastDatabaseOk, lastEvidenceOk, lastRestore, lastRestoreOk] = await Promise.all([
    prisma.backupRun.findFirst({ where: { kind: "DATABASE" }, orderBy: { finishedAt: "desc" } }),
    prisma.backupRun.findFirst({ where: { kind: "DATABASE", status: "OK" }, orderBy: { finishedAt: "desc" } }),
    prisma.backupRun.findFirst({ where: { kind: "EVIDENCE", status: "OK" }, orderBy: { finishedAt: "desc" } }),
    prisma.backupRun.findFirst({ where: { kind: "RESTORE_TEST" }, orderBy: { finishedAt: "desc" } }),
    prisma.backupRun.findFirst({ where: { kind: "RESTORE_TEST", status: "OK" }, orderBy: { finishedAt: "desc" } }),
  ]);
  // En desarrollo sin servicio de respaldo no hay nada que vigilar
  const monitored = production() || lastDatabase !== null;
  return { monitored, lastDatabase, lastDatabaseOk, lastEvidenceOk, lastRestore, lastRestoreOk };
}

export interface BackupIssue {
  key: string;
  title: string;
  severity: "HIGH" | "CRITICAL" | "MEDIUM";
}

/** Problemas a partir del estado (puro, para pruebas). `uptimeMinutes` evita alertar recién desplegado. */
export function backupIssues(s: BackupStatus, now: Date, uptimeMinutes: number, isProduction = production()): BackupIssue[] {
  if (!s.monitored) return [];
  const issues: BackupIssue[] = [];
  const minutes = (d: Date) => (now.getTime() - d.getTime()) / 60_000;
  const { maxAgeMinutes, restoreMaxDays } = BACKUP_LIMITS;

  if (s.lastDatabaseOk ? minutes(s.lastDatabaseOk.finishedAt) > maxAgeMinutes : uptimeMinutes > maxAgeMinutes) {
    issues.push({ key: "backup:stale", severity: "CRITICAL", title: `Sin respaldo exitoso de la base de datos en más de ${Math.round(maxAgeMinutes / 60)} h (RPO de 1 h)` });
  }
  if (s.lastDatabase?.status === "FAILED") {
    const err = (s.lastDatabase.details as { error?: string } | null)?.error ?? "";
    issues.push({ key: "backup:failed", severity: "HIGH", title: `Falló el último respaldo de la base de datos${err ? `: ${err.slice(0, 120)}` : ""}` });
  }
  const d = (s.lastDatabaseOk?.details ?? {}) as { offsiteConfigured?: boolean; offsiteError?: string };
  if (s.lastDatabaseOk && d.offsiteConfigured && !s.lastDatabaseOk.offsite) {
    issues.push({ key: "backup:offsite", severity: "HIGH", title: "El último respaldo no llegó a la copia fuera de sitio (S3)" });
  }
  if (isProduction && s.lastDatabaseOk && !s.lastDatabaseOk.encrypted) {
    issues.push({ key: "backup:plaintext", severity: "CRITICAL", title: "Hay respaldos sin cifrar en producción" });
  }
  if (s.lastRestore?.status === "FAILED") {
    issues.push({ key: "backup:restore-failed", severity: "CRITICAL", title: "Falló la prueba de restauración del respaldo" });
  }
  const overdue = s.lastRestoreOk ? minutes(s.lastRestoreOk.finishedAt) > restoreMaxDays * 1440 : isProduction && uptimeMinutes > restoreMaxDays * 1440;
  if (overdue) issues.push({ key: "backup:restore-overdue", severity: "HIGH", title: `Más de ${restoreMaxDays} días sin prueba de restauración exitosa` });
  return issues;
}

/** Tarea periódica (/api/tareas/respaldos). */
export async function checkBackupsJob(now = new Date()) {
  const s = await backupStatus();
  const issues = backupIssues(s, now, process.uptime() / 60);
  for (const i of issues) {
    log.warn("backup.issue", { key: i.key, title: i.title });
    await raiseSecurityAlert({ type: "BACKUP_FAILED", severity: i.severity, title: i.title, dedupeKey: i.key });
  }
  return { monitored: s.monitored, issues: issues.length };
}
