-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "enrolledAt" TIMESTAMPTZ(3),
ADD COLUMN     "enrolledById" TEXT,
ADD COLUMN     "publicKey" JSONB,
ADD COLUMN     "revokedAt" TIMESTAMPTZ(3),
ADD COLUMN     "revokedById" TEXT,
ADD COLUMN     "revokedReason" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "pinFailedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pinHash" TEXT,
ADD COLUMN     "pinSetAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "device_outages" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_outages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "device_outages_deviceId_endedAt_idx" ON "device_outages"("deviceId", "endedAt");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_enrolledById_fkey" FOREIGN KEY ("enrolledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_revokedById_fkey" FOREIGN KEY ("revokedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_outages" ADD CONSTRAINT "device_outages_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "devices"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- SEC-005 (D-S15): permiso para registrar y revocar tabletas de caseta
INSERT INTO "permissions" ("id", "key", "group", "description")
VALUES ('perm_devices.manage', 'devices.manage', 'Administración', 'Registrar y revocar tabletas de caseta')
ON CONFLICT DO NOTHING;
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE r."key" IN ('SUPERADMIN', 'SECURITY_MANAGER', 'SHIFT_SUPERVISOR') AND p."key" = 'devices.manage'
ON CONFLICT DO NOTHING;
