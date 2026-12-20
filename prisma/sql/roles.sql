-- SEC-020 · Roles de base de datos con mínimo privilegio (D-S09). Idempotente.
-- Ejecutar como superusuario de PostgreSQL, después de crear la base:
--   psql -v owner=sca -v app_password='…' -v readonly_password='…' -d sca -f prisma/sql/roles.sql
--
--   :owner          dueño del esquema; lo usan SOLO las migraciones, el seed y db:bootstrap
--   sca_app         la aplicación: lectura/escritura sin DDL, bitácora y evidencias solo INSERT
--   sca_readonly    consultas y reportes externos (sin usuarios ni configuración)
--   sca_backup      respaldos (SEC-018): lee todo sin RLS, solo escribe en backup_runs.
--                   Se crea si se pasa -v backup_password='…'
\set ON_ERROR_STOP on

SELECT format('CREATE ROLE sca_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_app') \gexec
SELECT format('ALTER ROLE sca_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'app_password') \gexec

SELECT format('CREATE ROLE sca_readonly LOGIN PASSWORD %L', :'readonly_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_readonly') \gexec
SELECT format('ALTER ROLE sca_readonly LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'readonly_password') \gexec
-- SEC-027: tiempo máximo por consulta y por transacción ociosa (respaldo del límite que fija la app)
ALTER ROLE sca_app SET statement_timeout = '30s';
ALTER ROLE sca_app SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE sca_readonly SET statement_timeout = '120s';

-- Ninguno puede crear objetos en el esquema público
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('GRANT CONNECT ON DATABASE %I TO sca_app, sca_readonly', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO sca_app, sca_readonly;

-- Tablas futuras creadas por el dueño (migraciones)
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sca_app', :'owner') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sca_app', :'owner') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT ON TABLES TO sca_readonly', :'owner') \gexec

-- Tablas existentes (si ya se migró)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sca_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sca_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sca_readonly;
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON "_prisma_migrations" FROM sca_app, sca_readonly;
  END IF;
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs", "seals", "inspections", "inspection_items", "exception_authorizations" FROM sca_app;
    REVOKE DELETE, TRUNCATE ON "access_records", "record_amendments" FROM sca_app;
    REVOKE ALL ON "users", "system_settings" FROM sca_readonly;
  END IF;
  IF to_regclass('public.backup_runs') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "backup_runs" FROM sca_app; -- SEC-018: solo el respaldo escribe
  END IF;
  IF to_regclass('public.config_changes') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "config_changes" FROM sca_app; -- D-062: historial inmutable
    REVOKE DELETE, TRUNCATE ON "modules", "config_versions" FROM sca_app;
  END IF;
  IF to_regclass('public.pension_seals') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "pension_seals" FROM sca_app; -- D-064: sellos de pensión inmutables
    REVOKE DELETE, TRUNCATE ON "pension_stays", "dock_calls" FROM sca_app;
  END IF;
END $$;

-- SEC-018 · Rol de respaldos: pg_dump necesita leer todas las filas (FORCE RLS bloquea incluso al
-- dueño), sin poder modificar datos ni esquema. Solo inserta su propia bitácora (backup_runs).
\if :{?backup_password}
SELECT format('CREATE ROLE sca_backup LOGIN PASSWORD %L', :'backup_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_backup') \gexec
-- En PostgreSQL administrado (RDS, Azure) donde no se pueda otorgar BYPASSRLS: -v backup_rls=on crea el
-- rol sin él y el respaldo corre con BACKUP_PG_DUMP_ROW_SECURITY=true (la política site_scope deja ver
-- todo cuando la sesión no fija sca.site_ids; docs/despliegue/ARQUITECTURA.md §7).
\if :{?backup_rls}
SELECT format('ALTER ROLE sca_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L', :'backup_password') \gexec
\else
SELECT format('ALTER ROLE sca_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS PASSWORD %L', :'backup_password') \gexec
\endif
GRANT pg_read_all_data TO sca_backup;
SELECT format('GRANT CONNECT ON DATABASE %I TO sca_backup', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO sca_backup;
ALTER ROLE sca_backup SET default_transaction_read_only = on;
DO $$
BEGIN
  IF to_regclass('public.backup_runs') IS NOT NULL THEN
    GRANT INSERT ON "backup_runs" TO sca_backup;
  END IF;
END $$;
\endif
