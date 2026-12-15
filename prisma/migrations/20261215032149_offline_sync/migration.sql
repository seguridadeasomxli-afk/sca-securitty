-- AlterTable
ALTER TABLE "access_records" ADD COLUMN     "entrySyncedAt" TIMESTAMPTZ(3),
ADD COLUMN     "exitClientId" TEXT,
ADD COLUMN     "exitSyncedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "access_records_exitClientId_key" ON "access_records"("exitClientId");

