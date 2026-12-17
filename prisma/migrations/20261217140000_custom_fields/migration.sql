-- CreateEnum
CREATE TYPE "CustomFieldEntity" AS ENUM ('ACCESS_RECORD', 'CARGO_ACCESS', 'VEHICLE_ACCESS', 'UTILITY_TRIP');

-- CreateEnum
CREATE TYPE "CustomFieldPhase" AS ENUM ('ENTRY', 'EXIT');

-- DropIndex
DROP INDEX "custom_catalog_values_data_gin";

-- AlterTable
ALTER TABLE "access_records" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "customFieldsVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "cargo_access" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "customFieldsVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "utility_trips" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "customFieldsVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "vehicle_access" ADD COLUMN     "customFields" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "customFieldsVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "custom_field_definitions" (
    "id" TEXT NOT NULL,
    "entity" "CustomFieldEntity" NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "CustomFieldType" NOT NULL,
    "validation" JSONB,
    "listCatalogKey" TEXT,
    "personalData" BOOLEAN NOT NULL DEFAULT false,
    "appliesTo" TEXT[],
    "phase" "CustomFieldPhase" NOT NULL DEFAULT 'ENTRY',
    "help" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_bindings" (
    "id" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "level" "ConfigLevel" NOT NULL,
    "targetId" TEXT NOT NULL,
    "siteId" TEXT,
    "state" "ModuleState" NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "custom_field_bindings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_definitions_entity_key_key" ON "custom_field_definitions"("entity", "key");

-- CreateIndex
CREATE INDEX "custom_field_bindings_siteId_idx" ON "custom_field_bindings"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_bindings_definitionId_level_targetId_key" ON "custom_field_bindings"("definitionId", "level", "targetId");

-- AddForeignKey
ALTER TABLE "custom_field_bindings" ADD CONSTRAINT "custom_field_bindings_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Búsqueda por valor: custom_fields @> '{"orden_compra":"4500123"}'
CREATE INDEX "access_records_customFields_gin" ON "access_records" USING GIN ("customFields" jsonb_path_ops);
CREATE INDEX "cargo_access_customFields_gin" ON "cargo_access" USING GIN ("customFields" jsonb_path_ops);
CREATE INDEX "vehicle_access_customFields_gin" ON "vehicle_access" USING GIN ("customFields" jsonb_path_ops);
CREATE INDEX "utility_trips_customFields_gin" ON "utility_trips" USING GIN ("customFields" jsonb_path_ops);

-- Claves seguras (D-058 §6.3): formato y sin palabras reservadas
ALTER TABLE "custom_field_definitions" ADD CONSTRAINT "custom_field_definitions_key_check"
  CHECK ("key" ~ '^[a-z][a-z0-9_]{1,39}$' AND "key" NOT IN ('constructor', 'prototype', 'proto', 'id', 'select', 'from', 'where', 'table'));
ALTER TABLE "custom_field_bindings" ADD CONSTRAINT "custom_field_bindings_level_check" CHECK ("level" IN ('ORGANIZATION', 'SITE', 'CHECKPOINT'));

-- Vinculaciones por sitio: RLS (las de organización se leen siempre)
ALTER TABLE "custom_field_bindings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "custom_field_bindings" FORCE ROW LEVEL SECURITY;
CREATE POLICY site_scope ON "custom_field_bindings" USING (sca_site_or_global("siteId")) WITH CHECK (sca_site_write_allowed("siteId"));

-- Registros cerrados: los campos personalizados son inmutables, salvo anonimización (valores a null)
CREATE OR REPLACE FUNCTION access_records_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  c text;
  k text;
  amend text := nullif(current_setting('sca.amendment_id', true), '');
  anon_cols text[] := ARRAY['fullNameSnapshot', 'idNumber', 'idNumberHash', 'notes', 'exitNotes', 'authorizedBy', 'reasonText', 'customFields'];
  amend_cols text[] := ARRAY['entryAt', 'exitAt', 'badgeReturned', 'companySnapshot', 'notes'];
  anon_ok boolean := true;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'access_records: los registros no se eliminan (baja lógica)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status NOT IN ('CLOSED', 'DENIED') THEN
    RETURN NEW;
  END IF;
  o := to_jsonb(OLD) - 'updatedAt';
  n := to_jsonb(NEW) - 'updatedAt';
  IF n = o THEN
    RETURN NEW;
  END IF;
  IF OLD."hostConfirmedAt" IS NULL AND (n - 'hostConfirmedAt') = (o - 'hostConfirmedAt') THEN
    RETURN NEW;
  END IF;
  IF (n - anon_cols) = (o - anon_cols) THEN
    FOREACH c IN ARRAY anon_cols LOOP
      IF c = 'fullNameSnapshot' THEN
        anon_ok := anon_ok AND (n->>c = o->>c OR n->>c = 'Persona anonimizada');
      ELSIF c = 'customFields' THEN
        -- Solo se permite poner valores existentes en null; ninguna clave nueva
        IF EXISTS (SELECT 1 FROM jsonb_object_keys(n->c) x WHERE NOT (o->c ? x)) THEN
          anon_ok := false;
        END IF;
        FOR k IN SELECT jsonb_object_keys(o->c) LOOP
          anon_ok := anon_ok AND ((n->c->k) = (o->c->k) OR (n->c->k) = 'null'::jsonb);
        END LOOP;
      ELSE
        anon_ok := anon_ok AND (n->c = o->c OR n->c = 'null'::jsonb);
      END IF;
    END LOOP;
    IF anon_ok THEN
      RETURN NEW;
    END IF;
  END IF;
  IF amend IS NOT NULL AND (n - amend_cols) = (o - amend_cols) AND EXISTS (
    SELECT 1 FROM record_amendments a
    WHERE a.id = amend AND a."entityType" = 'AccessRecord' AND a."entityId" = NEW.id
      AND a.status = 'APPROVED' AND a."reviewedById" IS NOT NULL AND a."reviewedById" <> a."requestedById"
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'access_records: un registro cerrado no se modifica; usa una enmienda autorizada' USING ERRCODE = 'insufficient_privilege';
END;
$$;
