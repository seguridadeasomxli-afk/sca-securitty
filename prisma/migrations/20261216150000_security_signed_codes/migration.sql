-- SEC-023: QR de cita firmado y gafete firmado con versión
ALTER TYPE "SecurityAlertType" ADD VALUE 'FORGED_CODE';

ALTER TABLE "employees" ADD COLUMN "badgeVersion" INTEGER NOT NULL DEFAULT 1,
                        ADD COLUMN "badgeIssuedAt" TIMESTAMPTZ(3);

-- Citas existentes: su QR ya se envió sin firma; se siguen aceptando así.
ALTER TABLE "visits" ADD COLUMN "qrSigned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "visits" ALTER COLUMN "qrSigned" SET DEFAULT true;
