-- AlterTable
ALTER TABLE "cargo_access" ADD COLUMN     "blockedReason" TEXT;

-- Integridad operativa (D-021, D-029):
-- Un utilitario solo puede tener una salida abierta.
CREATE UNIQUE INDEX "utility_trips_open_vehicle_key"
  ON "utility_trips" ("vehicleId") WHERE "status" = 'OPEN' AND "deletedAt" IS NULL;

-- Un remolque no puede entrar en dos unidades abiertas al mismo tiempo.
CREATE UNIQUE INDEX "cargo_access_open_entry_trailer_key"
  ON "cargo_access" ("entryTrailerId") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "entryTrailerId" IS NOT NULL AND "deletedAt" IS NULL;

-- Un económico de tracto (por transportista) no puede tener dos entradas abiertas.
CREATE UNIQUE INDEX "cargo_access_open_tractor_economic_key"
  ON "cargo_access" ("carrierCompanyId", "tractorEconomic") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "carrierCompanyId" IS NOT NULL AND "tractorEconomic" IS NOT NULL AND "deletedAt" IS NULL;
