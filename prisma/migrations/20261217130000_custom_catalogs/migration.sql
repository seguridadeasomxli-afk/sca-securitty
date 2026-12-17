-- CreateEnum
CREATE TYPE "CustomCatalogScope" AS ENUM ('GLOBAL', 'SITE');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'LIST', 'BOOLEAN');

-- CreateTable
CREATE TABLE "custom_catalogs" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "scope" "CustomCatalogScope" NOT NULL DEFAULT 'GLOBAL',
    "parentCatalogId" TEXT,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_catalogs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_catalog_fields" (
    "id" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "CustomFieldType" NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "validation" JSONB,
    "listCatalogKey" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "personalData" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "custom_catalog_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_catalog_values" (
    "id" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "parentValueId" TEXT,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "systemCode" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "siteId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_catalog_values_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "custom_catalogs_key_key" ON "custom_catalogs"("key");

-- CreateIndex
CREATE UNIQUE INDEX "custom_catalog_fields_catalogId_key_key" ON "custom_catalog_fields"("catalogId", "key");

-- CreateIndex
CREATE INDEX "custom_catalog_values_catalogId_active_sortOrder_idx" ON "custom_catalog_values"("catalogId", "active", "sortOrder");

-- CreateIndex
CREATE INDEX "custom_catalog_values_siteId_idx" ON "custom_catalog_values"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "custom_catalog_values_catalogId_code_key" ON "custom_catalog_values"("catalogId", "code");

-- AddForeignKey
ALTER TABLE "custom_catalogs" ADD CONSTRAINT "custom_catalogs_parentCatalogId_fkey" FOREIGN KEY ("parentCatalogId") REFERENCES "custom_catalogs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_catalog_fields" ADD CONSTRAINT "custom_catalog_fields_catalogId_fkey" FOREIGN KEY ("catalogId") REFERENCES "custom_catalogs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_catalog_values" ADD CONSTRAINT "custom_catalog_values_catalogId_fkey" FOREIGN KEY ("catalogId") REFERENCES "custom_catalogs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_catalog_values" ADD CONSTRAINT "custom_catalog_values_parentValueId_fkey" FOREIGN KEY ("parentValueId") REFERENCES "custom_catalog_values"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Valores por sitio: RLS (los globales se leen siempre; solo los escribe un usuario de toda la organización)
ALTER TABLE "custom_catalog_values" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_catalog_values" FORCE ROW LEVEL SECURITY;
CREATE POLICY site_scope ON "custom_catalog_values" USING (sca_site_or_global("siteId")) WITH CHECK (sca_site_write_allowed("siteId"));
ALTER TABLE "custom_catalogs" ADD CONSTRAINT "custom_catalogs_key_check" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,39}$');
ALTER TABLE "custom_catalog_fields" ADD CONSTRAINT "custom_catalog_fields_key_check" CHECK ("key" ~ '^[a-z][a-z0-9_]{0,39}$');
CREATE INDEX "custom_catalog_values_data_gin" ON "custom_catalog_values" USING GIN ("data" jsonb_path_ops);

-- Un valor de sistema no cambia de clave ni se borra (D-060)
CREATE OR REPLACE FUNCTION sca_custom_value_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'custom_catalog_values: baja solo lógica';
  END IF;
  IF OLD."systemCode" IS NOT NULL AND (NEW."systemCode" IS DISTINCT FROM OLD."systemCode" OR NEW."code" <> OLD."code") THEN
    RAISE EXCEPTION 'custom_catalog_values: valor de sistema protegido';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER custom_catalog_values_guard BEFORE UPDATE OR DELETE ON "custom_catalog_values" FOR EACH ROW EXECUTE FUNCTION sca_custom_value_guard();
