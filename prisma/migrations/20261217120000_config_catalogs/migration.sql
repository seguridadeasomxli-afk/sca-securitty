-- AlterTable
ALTER TABLE "identification_types" ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "movement_types" ADD COLUMN     "behavior" TEXT,
ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "operation_types" ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "visit_reasons" ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "catalog_restrictions" (
    "id" TEXT NOT NULL,
    "catalogKey" TEXT NOT NULL,
    "level" "ConfigLevel" NOT NULL,
    "targetId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "allowedIds" TEXT[],
    "reason" TEXT NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "catalog_restrictions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "catalog_restrictions_siteId_idx" ON "catalog_restrictions"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "catalog_restrictions_catalogKey_level_targetId_key" ON "catalog_restrictions"("catalogKey", "level", "targetId");

-- AddForeignKey
ALTER TABLE "identification_types" ADD CONSTRAINT "identification_types_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_reasons" ADD CONSTRAINT "visit_reasons_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_types" ADD CONSTRAINT "movement_types_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operation_types" ADD CONSTRAINT "operation_types_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- C5: orden inicial = orden alfabético actual (sin cambio visible); comportamiento de sistema = su clave
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['identification_types', 'visit_reasons', 'movement_types', 'operation_types'] LOOP
    EXECUTE format('UPDATE %I x SET "sortOrder" = o.n * 10 FROM (SELECT id, row_number() OVER (ORDER BY name) AS n FROM %I) o WHERE o.id = x.id', t, t);
  END LOOP;
END $$;
UPDATE "movement_types" SET "behavior" = "code" WHERE "code" IN ('LOAD', 'UNLOAD', 'EMPTY', 'TRAILER_SWAP', 'YARD_MOVE');
ALTER TABLE "movement_types" ADD CONSTRAINT "movement_types_behavior_check"
  CHECK ("behavior" IS NULL OR "behavior" IN ('LOAD', 'UNLOAD', 'EMPTY', 'TRAILER_SWAP', 'YARD_MOVE'));

-- Restricciones por sitio/caseta: datos por sitio → RLS
ALTER TABLE "catalog_restrictions" ADD CONSTRAINT "catalog_restrictions_level_check" CHECK ("level" IN ('SITE', 'CHECKPOINT'));
ALTER TABLE "catalog_restrictions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "catalog_restrictions" FORCE ROW LEVEL SECURITY;
CREATE POLICY site_scope ON "catalog_restrictions" USING (sca_site_allowed("siteId")) WITH CHECK (sca_site_allowed("siteId"));
