-- Roles por base de datos (docs/despliegue/ARQUITECTURA.md §7, D-055).
-- En una instancia PostgreSQL compartida por varios clientes (RDS), los roles son globales: cada
-- base usa los suyos con el prefijo del nombre de la base (<base>_app, <base>_readonly,
-- <base>_backup). Para la base "sca" (desarrollo, compose de producción) son sca_app, sca_readonly
-- y sca_backup, como hasta ahora. Las migraciones nuevas que otorguen o quiten privilegios deben
-- usar sca_role('app' | 'readonly' | 'backup') en lugar del nombre fijo.
CREATE OR REPLACE FUNCTION sca_role(kind text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT current_database() || '_' || kind
$$;

-- Reaplica (idempotente) los privilegios de las migraciones anteriores a los roles de ESTA base
DO $$
DECLARE
  app text := sca_role('app');
  ro  text := sca_role('readonly');
  bk  text := sca_role('backup');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app) THEN
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', app);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO %I', app);
    EXECUTE format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO %I', app);
    EXECUTE format('REVOKE ALL ON "_prisma_migrations" FROM %I', app);
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs", "seals", "inspections", "inspection_items", "exception_authorizations" FROM %I', app);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON "access_records", "record_amendments" FROM %I', app);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "backup_runs" FROM %I', app);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ro) THEN
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', ro);
    EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA public TO %I', ro);
    EXECUTE format('REVOKE ALL ON "_prisma_migrations", "users", "system_settings" FROM %I', ro);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = bk) THEN
    EXECUTE format('GRANT INSERT ON "backup_runs" TO %I', bk);
  END IF;
END $$;
