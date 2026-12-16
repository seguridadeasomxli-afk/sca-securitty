#!/usr/bin/env bash
# Crea o actualiza los roles sca_app, sca_readonly y sca_backup en el PostgreSQL de docker compose
# (para volúmenes creados antes de la fase de seguridad). Idempotente.
# Uso: bash scripts/db-roles.sh            (desarrollo: contraseñas de .env)
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && set -a && . ./.env && set +a
APP_PW="${DB_APP_PASSWORD:-sca_app_dev}"
RO_PW="${DB_READONLY_PASSWORD:-sca_ro_dev}"
BK_PW="${DB_BACKUP_PASSWORD:-sca_backup_dev}"
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U sca -d sca \
  -v owner=sca -v app_password="$APP_PW" -v readonly_password="$RO_PW" -v backup_password="$BK_PW" -f - < prisma/sql/roles.sql
echo "Roles listos: sca_app (aplicación), sca_readonly (consultas) y sca_backup (respaldos)."
