-- SEC-014: sitio de cada evidencia (alcance al servirla) y tipo de alerta MALWARE
ALTER TYPE "SecurityAlertType" ADD VALUE IF NOT EXISTS 'MALWARE';

ALTER TABLE "evidences" ADD COLUMN "siteId" TEXT;

-- La llave del objeto empieza con el código del sitio en minúsculas (storeEvidence)
UPDATE "evidences" e
SET "siteId" = s."id"
FROM "sites" s
WHERE e."siteId" IS NULL AND lower(s."code") = split_part(e."objectKey", '/', 1);

CREATE INDEX "evidences_siteId_idx" ON "evidences"("siteId");
