-- AlterTable
ALTER TABLE "access_records" ADD COLUMN     "cargoAccessId" TEXT;

-- CreateIndex
CREATE INDEX "access_records_cargoAccessId_idx" ON "access_records"("cargoAccessId");

-- CreateIndex
CREATE INDEX "access_records_vehicleAccessId_idx" ON "access_records"("vehicleAccessId");

-- AddForeignKey
ALTER TABLE "access_records" ADD CONSTRAINT "access_records_cargoAccessId_fkey" FOREIGN KEY ("cargoAccessId") REFERENCES "cargo_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;
