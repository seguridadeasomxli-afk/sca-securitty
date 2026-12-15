-- DropIndex
DROP INDEX "driver_profiles_licenseNumber_key";

-- DropIndex
DROP INDEX "persons_idTypeId_idNumber_key";

-- DropIndex
DROP INDEX "restricted_entries_idNumber_idx";

-- AlterTable
ALTER TABLE "access_records" ADD COLUMN     "idNumberHash" TEXT;

-- AlterTable
ALTER TABLE "cargo_access" ADD COLUMN     "licenseNumberHash" TEXT;

-- AlterTable
ALTER TABLE "driver_profiles" ADD COLUMN     "licenseNumberHash" TEXT;

-- AlterTable
ALTER TABLE "persons" ADD COLUMN     "idNumberHash" TEXT;

-- AlterTable
ALTER TABLE "restricted_entries" ADD COLUMN     "idNumberHash" TEXT;

-- CreateIndex
CREATE INDEX "access_records_idNumberHash_idx" ON "access_records"("idNumberHash");

-- CreateIndex
CREATE INDEX "cargo_access_licenseNumberHash_idx" ON "cargo_access"("licenseNumberHash");

-- CreateIndex
CREATE UNIQUE INDEX "driver_profiles_licenseNumberHash_key" ON "driver_profiles"("licenseNumberHash");

-- CreateIndex
CREATE UNIQUE INDEX "persons_idTypeId_idNumberHash_key" ON "persons"("idTypeId", "idNumberHash");

-- CreateIndex
CREATE INDEX "restricted_entries_idNumberHash_idx" ON "restricted_entries"("idNumberHash");


-- Anonimizar también borra el índice ciego (SEC-013): se agrega idNumberHash a las columnas de anonimización
CREATE OR REPLACE FUNCTION access_records_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  c text;
  amend text := nullif(current_setting('sca.amendment_id', true), '');
  anon_cols text[] := ARRAY['fullNameSnapshot', 'idNumber', 'idNumberHash', 'notes', 'exitNotes', 'authorizedBy', 'reasonText'];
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
