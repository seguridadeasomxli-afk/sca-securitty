-- Bitácora de auditoría append-only (D-006): se rechaza cualquier UPDATE o DELETE.
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs es de solo inserción (operación % no permitida)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();

-- Integridad operativa que Prisma no expresa:
-- Una placa de tracto no puede tener dos entradas abiertas al mismo tiempo en la organización.
CREATE UNIQUE INDEX "cargo_access_open_tractor_plate_key"
  ON "cargo_access" ("tractorPlate") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "deletedAt" IS NULL;

-- Un vehículo ligero no puede tener dos entradas abiertas.
CREATE UNIQUE INDEX "vehicle_access_open_plate_key"
  ON "vehicle_access" ("plate") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "deletedAt" IS NULL;

-- Un empleado no puede tener dos entradas abiertas.
CREATE UNIQUE INDEX "access_records_open_employee_key"
  ON "access_records" ("employeeId") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "employeeId" IS NOT NULL AND "deletedAt" IS NULL;

-- Un gafete solo puede estar en un registro abierto.
CREATE UNIQUE INDEX "access_records_open_badge_key"
  ON "access_records" ("badgeId") WHERE "status" IN ('OPEN', 'EXIT_BLOCKED') AND "badgeId" IS NOT NULL AND "deletedAt" IS NULL;

-- Un remolque solo puede tener una estancia abierta en patio.
CREATE UNIQUE INDEX "yard_stays_open_trailer_key"
  ON "yard_stays" ("trailerId") WHERE "status" = 'IN_YARD';

-- Búsqueda universal por texto (caseta): índices trigram.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "persons_fullName_trgm" ON "persons" USING gin ("fullName" gin_trgm_ops);
CREATE INDEX "employees_fullName_trgm" ON "employees" USING gin ("fullName" gin_trgm_ops);
CREATE INDEX "access_records_fullNameSnapshot_trgm" ON "access_records" USING gin ("fullNameSnapshot" gin_trgm_ops);
