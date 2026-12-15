-- CreateEnum
CREATE TYPE "SecurityAlertType" AS ENUM ('AUDIT_CHAIN_BROKEN', 'BRUTE_FORCE', 'ACCOUNT_LOCKED', 'CROSS_SITE_DENIED', 'MASS_EXPORT', 'PRIVILEGE_CHANGE', 'DEVICE_REVOKED', 'OFFLINE_SYNC_REVIEW', 'CONFIG');

-- CreateTable
CREATE TABLE "security_alerts" (
    "id" TEXT NOT NULL,
    "type" "SecurityAlertType" NOT NULL,
    "severity" "AlertSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMPTZ(3),
    "acknowledgedById" TEXT,
    "notifiedAt" TIMESTAMPTZ(3),

    CONSTRAINT "security_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "security_alerts_acknowledgedAt_createdAt_idx" ON "security_alerts"("acknowledgedAt", "createdAt");

-- CreateIndex
CREATE INDEX "security_alerts_dedupeKey_idx" ON "security_alerts"("dedupeKey");

-- AddForeignKey
ALTER TABLE "security_alerts" ADD CONSTRAINT "security_alerts_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

