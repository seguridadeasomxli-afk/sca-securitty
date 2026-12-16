#!/usr/bin/env bash
# Pruebas completas contra una BD nueva, tal como corren en CI (SEC-019): migraciones, roles de
# mínimo privilegio, seed, integración, seguridad (incluye RLS y respaldos) y, con E2E=1, Playwright.
# Requiere PostgreSQL (dueño `sca`) y Redis accesibles, psql y Node.js.
# Uso: PGHOST=localhost PGPORT=5432 PG_SUPERUSER_PASSWORD=… bash scripts/ci-pruebas.sh   (E2E=1 agrega Playwright)
# Con PG_SUPERUSER_PASSWORD (usuario postgres) crea el dueño `sca` sin superusuario, como en producción.
set -euo pipefail
cd "$(dirname "$0")/.."

PGHOST="${PGHOST:-localhost}"; PGPORT="${PGPORT:-5432}"
OWNER_PW="${PG_OWNER_PASSWORD:-sca}"
REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
paso() { printf '\n==> %s\n' "$1"; }

if [ ! -f .env ]; then
  paso "Creando .env de CI con secretos efímeros"
  secreto() { node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))'; }
  sed -e "s|^AUTH_SECRET=.*|AUTH_SECRET=\"$(secreto)\"|" \
      -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=\"$(secreto)\"|" \
      -e "s|^DATABASE_URL=.*|DATABASE_URL=\"postgresql://sca_app:sca_app_dev@$PGHOST:$PGPORT/sca?schema=public\"|" \
      -e "s|^MIGRATE_DATABASE_URL=.*|MIGRATE_DATABASE_URL=\"postgresql://sca:$OWNER_PW@$PGHOST:$PGPORT/sca?schema=public\"|" \
      -e "s|^REDIS_URL=.*|REDIS_URL=\"$REDIS_URL\"|" \
      -e "s|^SCA_DEMO_HINTS=.*|SCA_DEMO_HINTS=1|" .env.example > .env
fi

# Como en producción (deploy/postgres-init): el dueño del esquema NO es superusuario; si no lo
# fuera, se saltaría RLS y las pruebas de FORCE RLS no probarían nada.
if [ -n "${PG_SUPERUSER_PASSWORD:-}" ]; then
  paso "Creando el dueño sca sin superusuario (como en producción)"
  PGPASSWORD="$PG_SUPERUSER_PASSWORD" psql -h "$PGHOST" -p "$PGPORT" -U postgres -d postgres -q -v ON_ERROR_STOP=1 -v pw="$OWNER_PW" <<'SQL'
SELECT format('CREATE ROLE sca LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD %L', :'pw') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca') \gexec
SELECT 'CREATE DATABASE sca OWNER sca' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'sca') \gexec
SQL
  PGPASSWORD="$PG_SUPERUSER_PASSWORD" psql -h "$PGHOST" -p "$PGPORT" -U postgres -d sca -q -v ON_ERROR_STOP=1 -c "ALTER SCHEMA public OWNER TO sca"
fi
[ "$(PGPASSWORD="$OWNER_PW" psql -h "$PGHOST" -p "$PGPORT" -U sca -d sca -Atc 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user')" = "f" ] \
  || { echo "ERROR: el dueño sca es superusuario; las pruebas de RLS no serían válidas."; exit 1; }

# Los roles (sca_backup lleva BYPASSRLS) los crea el superusuario, como 10-roles.sh en producción
roles() {
  if [ -n "${PG_SUPERUSER_PASSWORD:-}" ]; then R_USER=postgres; R_PW="$PG_SUPERUSER_PASSWORD"; else R_USER=sca; R_PW="$OWNER_PW"; fi
  PGPASSWORD="$R_PW" psql -h "$PGHOST" -p "$PGPORT" -U "$R_USER" -d sca -q -v ON_ERROR_STOP=1 \
    -v owner=sca -v app_password=sca_app_dev -v readonly_password=sca_ro_dev -v backup_password=sca_backup_dev \
    -f prisma/sql/roles.sql
}

paso "Roles de BD, migraciones y seed"
roles
npm run db:deploy
npm run db:seed
roles   # permisos sobre las tablas creadas por las migraciones
if [ "${SOLO_PREPARAR:-0}" = "1" ]; then echo "BD lista (SOLO_PREPARAR=1)."; exit 0; fi

paso "Pruebas de integración"
npm run test:integration
npm run db:seed   # las pruebas de integración escriben en la BD de demo

paso "Pruebas de seguridad (RLS, roles, inmutabilidad, MFA, sesiones, respaldos…)"
npm run test:security

if [ "${E2E:-0}" = "1" ]; then
  paso "E2E (build de producción + Playwright)"
  npm run db:seed
  npm run build
  npm run test:e2e -- --trace off
fi
echo "Pruebas de CI completas."
