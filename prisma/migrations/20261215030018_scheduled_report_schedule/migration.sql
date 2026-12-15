-- AlterTable
ALTER TABLE "scheduled_reports" ADD COLUMN     "deletedAt" TIMESTAMPTZ(3),
ADD COLUMN     "hour" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastStatus" TEXT,
ADD COLUMN     "nextRunAt" TIMESTAMPTZ(3),
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'America/Mexico_City';

-- CreateIndex
CREATE INDEX "scheduled_reports_nextRunAt_idx" ON "scheduled_reports"("nextRunAt");

-- Hora local válida (no lo modela Prisma)
ALTER TABLE "scheduled_reports" ADD CONSTRAINT "scheduled_reports_hour_check" CHECK ("hour" BETWEEN 0 AND 23);
