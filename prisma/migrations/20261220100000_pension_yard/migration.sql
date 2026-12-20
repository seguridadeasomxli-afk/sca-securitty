-- CreateEnum
CREATE TYPE "PensionUnitKind" AS ENUM ('UNIT_WITH_DRIVER', 'TRAILER_ONLY');

-- CreateEnum
CREATE TYPE "PensionStayStatus" AS ENUM ('IN_PENSION', 'CALLED', 'DEPARTED_TO_PLANT', 'LEFT');

-- CreateEnum
CREATE TYPE "DockCallStatus" AS ENUM ('PENDING', 'NOTIFIED', 'EN_ROUTE', 'ATTENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DockCallPriority" AS ENUM ('NORMAL', 'URGENT');

-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'DOCK_CALL_OVERDUE';

-- CreateTable
CREATE TABLE "pension_stays" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "kind" "PensionUnitKind" NOT NULL,
    "driverPersonId" TEXT,
    "driverName" TEXT,
    "licenseNumber" TEXT,
    "licenseNumberHash" TEXT,
    "licenseExpiresAt" TIMESTAMPTZ(3),
    "carrierCompanyId" TEXT,
    "carrierSnapshot" TEXT NOT NULL,
    "tractorPlate" TEXT,
    "tractorEconomic" TEXT,
    "trailerEconomic" TEXT,
    "trailerPlate" TEXT,
    "trailerType" "TrailerType",
    "containerNumber" TEXT,
    "movementTypeId" TEXT NOT NULL,
    "operationTypeId" TEXT NOT NULL,
    "shipmentCode" TEXT,
    "customerRef" TEXT,
    "loaded" BOOLEAN NOT NULL,
    "location" TEXT,
    "notes" TEXT,
    "status" "PensionStayStatus" NOT NULL DEFAULT 'IN_PENSION',
    "arrivedAt" TIMESTAMPTZ(3) NOT NULL,
    "arrivalCheckpointId" TEXT NOT NULL,
    "arrivalUserId" TEXT NOT NULL,
    "departedAt" TIMESTAMPTZ(3),
    "departureCheckpointId" TEXT,
    "departureUserId" TEXT,
    "departureNotes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pension_stays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pension_seals" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "pensionStayId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "type" "SealType" NOT NULL,
    "position" TEXT,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pension_seals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dock_calls" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "pensionStayId" TEXT NOT NULL,
    "dockId" TEXT NOT NULL,
    "priority" "DockCallPriority" NOT NULL DEFAULT 'NORMAL',
    "note" TEXT,
    "status" "DockCallStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMPTZ(3) NOT NULL,
    "requestedById" TEXT NOT NULL,
    "notifiedAt" TIMESTAMPTZ(3),
    "notifiedById" TEXT,
    "departedAt" TIMESTAMPTZ(3),
    "departedById" TEXT,
    "attendedAt" TIMESTAMPTZ(3),
    "cargoAccessId" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "notifyAlertAt" TIMESTAMPTZ(3),
    "entryAlertAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "dock_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pension_stays_clientId_key" ON "pension_stays"("clientId");

-- CreateIndex
CREATE INDEX "pension_stays_driverPersonId_idx" ON "pension_stays"("driverPersonId");

-- CreateIndex
CREATE INDEX "pension_stays_siteId_status_idx" ON "pension_stays"("siteId", "status");

-- CreateIndex
CREATE INDEX "pension_stays_tractorPlate_status_idx" ON "pension_stays"("tractorPlate", "status");

-- CreateIndex
CREATE INDEX "pension_stays_licenseNumberHash_idx" ON "pension_stays"("licenseNumberHash");

-- CreateIndex
CREATE INDEX "pension_seals_pensionStayId_idx" ON "pension_seals"("pensionStayId");

-- CreateIndex
CREATE UNIQUE INDEX "dock_calls_cargoAccessId_key" ON "dock_calls"("cargoAccessId");

-- CreateIndex
CREATE INDEX "dock_calls_siteId_status_idx" ON "dock_calls"("siteId", "status");

-- CreateIndex
CREATE INDEX "dock_calls_pensionStayId_idx" ON "dock_calls"("pensionStayId");

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_driverPersonId_fkey" FOREIGN KEY ("driverPersonId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_carrierCompanyId_fkey" FOREIGN KEY ("carrierCompanyId") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_movementTypeId_fkey" FOREIGN KEY ("movementTypeId") REFERENCES "movement_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_operationTypeId_fkey" FOREIGN KEY ("operationTypeId") REFERENCES "operation_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_arrivalCheckpointId_fkey" FOREIGN KEY ("arrivalCheckpointId") REFERENCES "checkpoints"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_arrivalUserId_fkey" FOREIGN KEY ("arrivalUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_departureCheckpointId_fkey" FOREIGN KEY ("departureCheckpointId") REFERENCES "checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_stays" ADD CONSTRAINT "pension_stays_departureUserId_fkey" FOREIGN KEY ("departureUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_seals" ADD CONSTRAINT "pension_seals_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_seals" ADD CONSTRAINT "pension_seals_pensionStayId_fkey" FOREIGN KEY ("pensionStayId") REFERENCES "pension_stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pension_seals" ADD CONSTRAINT "pension_seals_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_pensionStayId_fkey" FOREIGN KEY ("pensionStayId") REFERENCES "pension_stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_dockId_fkey" FOREIGN KEY ("dockId") REFERENCES "docks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_notifiedById_fkey" FOREIGN KEY ("notifiedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_departedById_fkey" FOREIGN KEY ("departedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_cargoAccessId_fkey" FOREIGN KEY ("cargoAccessId") REFERENCES "cargo_access"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dock_calls" ADD CONSTRAINT "dock_calls_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Patio pensión y llamadas a andén (docs/PATIO_PENSION.md, D-064): reglas que Prisma no conoce
-- ---------------------------------------------------------------------------------------------

-- Una sola llamada activa por estancia
CREATE UNIQUE INDEX "dock_calls_one_active_per_stay" ON "dock_calls"("pensionStayId")
  WHERE "status" IN ('PENDING', 'NOTIFIED', 'EN_ROUTE');

-- Un tracto no puede estar dos veces en el patio pensión del mismo sitio
CREATE UNIQUE INDEX "pension_stays_open_tractor" ON "pension_stays"("siteId", "tractorPlate")
  WHERE "status" IN ('IN_PENSION', 'CALLED') AND "tractorPlate" IS NOT NULL;

-- Sellos de pensión inmutables (evidencia CTPAT, igual que "seals")
CREATE TRIGGER pension_seals_immutable BEFORE UPDATE OR DELETE ON "pension_seals" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
CREATE TRIGGER pension_seals_no_truncate BEFORE TRUNCATE ON "pension_seals" FOR EACH STATEMENT EXECUTE FUNCTION sca_deny_truncate();

-- RLS por sitio (D-S10)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pension_stays', 'pension_seals', 'dock_calls']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY site_scope ON %I USING (sca_site_allowed("siteId")) WITH CHECK (sca_site_allowed("siteId"))', t);
  END LOOP;
END $$;

-- Privilegios (D-055): nada se borra; los sellos tampoco se editan
DO $$
DECLARE app text := sca_role('app');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app) THEN
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON "pension_seals" FROM %I', app);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON "pension_stays", "dock_calls" FROM %I', app);
  END IF;
END $$;
