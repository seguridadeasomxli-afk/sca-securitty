-- SEC-018: bitácora de respaldos y pruebas de restauración (escribe el servicio backup)
ALTER TYPE "SecurityAlertType" ADD VALUE 'BACKUP_FAILED';
CREATE TYPE "BackupRunKind" AS ENUM ('DATABASE', 'EVIDENCE', 'RESTORE_TEST');
CREATE TYPE "BackupRunStatus" AS ENUM ('OK', 'FAILED');

CREATE TABLE "backup_runs" (
    "id" TEXT NOT NULL,
    "kind" "BackupRunKind" NOT NULL,
    "status" "BackupRunStatus" NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "finishedAt" TIMESTAMPTZ(3) NOT NULL,
    "file" TEXT,
    "sizeBytes" BIGINT,
    "sha256" TEXT,
    "encrypted" BOOLEAN NOT NULL DEFAULT false,
    "offsite" BOOLEAN NOT NULL DEFAULT false,
    "details" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "backup_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "backup_runs_kind_finishedAt_idx" ON "backup_runs"("kind", "finishedAt");

-- Inmutable y la app solo lee
CREATE TRIGGER backup_runs_immutable BEFORE UPDATE OR DELETE ON "backup_runs" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_app') THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "backup_runs" FROM sca_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_backup') THEN
    GRANT INSERT ON "backup_runs" TO sca_backup;
  END IF;
END $$;
