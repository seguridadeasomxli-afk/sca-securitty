#!/bin/sh
# Primer arranque de PostgreSQL (docker-entrypoint-initdb.d): roles con mínimo privilegio
# (SEC-020, D-S09). Solo corre cuando el volumen de datos está vacío; para volúmenes
# existentes: bash scripts/db-roles.sh
set -eu
OWNER="${DB_OWNER_ROLE:-$POSTGRES_USER}"
if [ "$OWNER" != "$POSTGRES_USER" ]; then
  : "${DB_OWNER_PASSWORD:?Define DB_OWNER_PASSWORD}"
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v owner="$OWNER" -v pw="$DB_OWNER_PASSWORD" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'owner', :'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'owner') \gexec
SELECT format('ALTER DATABASE %I OWNER TO %I', current_database(), :'owner') \gexec
SELECT format('ALTER SCHEMA public OWNER TO %I', :'owner') \gexec
SQL
fi
# sca_backup (SEC-018) solo si se definió su contraseña
set --
[ -n "${DB_BACKUP_PASSWORD:-}" ] && set -- -v backup_password="$DB_BACKUP_PASSWORD"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v owner="$OWNER" -v app_password="${DB_APP_PASSWORD:?Define DB_APP_PASSWORD}" -v readonly_password="${DB_READONLY_PASSWORD:?Define DB_READONLY_PASSWORD}" \
  "$@" -f /sql/roles.sql
