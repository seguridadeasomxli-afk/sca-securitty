-- AlterTable
ALTER TABLE "access_records" ADD COLUMN     "privacyNoticeVersion" TEXT;

-- Una persona externa no puede tener dos entradas abiertas al mismo tiempo (D-021).
CREATE UNIQUE INDEX "access_records_open_person_key"
  ON "access_records" ("personId") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "personId" IS NOT NULL AND "deletedAt" IS NULL;
