-- SEC-021: momento de la última confirmación de identidad de la sesión (login o reautenticación)
ALTER TABLE "user_sessions" ADD COLUMN "reauthAt" TIMESTAMPTZ(3);
UPDATE "user_sessions" SET "reauthAt" = "createdAt" WHERE "reauthAt" IS NULL;
