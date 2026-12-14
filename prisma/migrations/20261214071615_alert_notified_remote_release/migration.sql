-- AlterTable
ALTER TABLE "alerts" ADD COLUMN     "notifiedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "cargo_access" ADD COLUMN     "releaseAuthorizationId" TEXT;

-- CreateIndex
CREATE INDEX "alerts_notifiedAt_idx" ON "alerts"("notifiedAt");

-- Las alertas históricas no se vuelven a notificar
UPDATE "alerts" SET "notifiedAt" = "createdAt" WHERE "notifiedAt" IS NULL;
