#!/usr/bin/env bash
# Alta de un cliente en la opción principal (runbooks/05_alta_cliente.md), DESPUÉS de agregar su
# celda en terraform.tfvars y aplicar Terraform. Crea su base de datos y roles en RDS, genera sus
# secretos directamente en Secrets Manager (nunca pasan por archivos ni por la terminal) y
# corre migraciones y el arranque (primer administrador).
#
#   alta-cliente.sh <staging|produccion> <cliente> <usuario-admin> <correo-admin>
#
# Necesita: aws CLI v2, jq, openssl y llegar a RDS (desde una tarea ECS, SSM o la VPN de la VPC).
# La conexión de administración usa el secreto administrado por RDS (sca_admin).
set -euo pipefail
ENTORNO="$1" CLIENTE="$2" ADMIN_USER="$3" ADMIN_EMAIL="$4"
DB="sca_${CLIENTE//-/_}"
CFG=$(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text)
jq -e --arg c "$CLIENTE" '.clientes[$c]' <<<"$CFG" >/dev/null || { echo "Primero agrega la celda en Terraform" >&2; exit 2; }
: "${RDS_HOST:?Define RDS_HOST (salida rds_endpoint de Terraform)}"
: "${RDS_SECRETO_ADMIN:?Define RDS_SECRETO_ADMIN (salida rds_secreto_admin_arn)}"

gen() { openssl rand -base64 32 | tr -d '\n'; }
pw() { openssl rand -hex 24; }
OWNER_PW=$(pw); APP_PW=$(pw); RO_PW=$(pw); BK_PW=$(pw)
ADMIN_PW=$(aws secretsmanager get-secret-value --secret-id "$RDS_SECRETO_ADMIN" --query SecretString --output text | jq -r .password)
export PGHOST="$RDS_HOST" PGUSER=sca_admin PGPASSWORD="$ADMIN_PW" PGSSLMODE=verify-full PGSSLROOTCERT="${PGSSLROOTCERT:-/etc/ssl/certs/rds-global-bundle.pem}"

echo "→ Base de datos ${DB} y rol dueño"
psql -v ON_ERROR_STOP=1 -d postgres <<SQL
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', '${DB}_owner', '${OWNER_PW}') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${DB}_owner') \gexec
GRANT "${DB}_owner" TO sca_admin;
SELECT format('CREATE DATABASE %I OWNER %I', '${DB}', '${DB}_owner') WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='${DB}') \gexec
REVOKE ALL ON DATABASE "${DB}" FROM PUBLIC;
SQL

# Los roles son globales en la instancia RDS: cada base usa <base>_app, <base>_readonly y
# <base>_backup (función sca_role(), migración 20261216180000). Mismo script de roles (SEC-020).
echo "→ Roles de mínimo privilegio (prisma/sql/roles.sql)"
sed -e "s/sca_app/${DB}_app/g" -e "s/sca_readonly/${DB}_readonly/g" -e "s/sca_backup/${DB}_backup/g" prisma/sql/roles.sql >/tmp/roles-${DB}.sql
psql -v ON_ERROR_STOP=1 -d "$DB" -v owner="${DB}_owner" -v app_password="$APP_PW" -v readonly_password="$RO_PW" \
  -v backup_password="$BK_PW" -v backup_rls=on -f /tmp/roles-${DB}.sql
python3 -c "import os; os.remove('/tmp/roles-${DB}.sql')"

url() { printf 'postgresql://%s:%s@%s:5432/%s?schema=public&sslmode=require' "$1" "$2" "$RDS_HOST" "$DB"; }
echo "→ Secretos en Secrets Manager"
aws secretsmanager put-secret-value --secret-id "sca/${ENTORNO}/${CLIENTE}/app" --secret-string "$(jq -n \
  --arg a "$(gen)" --arg e "$(gen)" --arg d "$(url "${DB}_app" "$APP_PW")" \
  --arg su "${SMTP_USER:-pendiente}" --arg sp "${SMTP_PASSWORD:-pendiente}" \
  '{AUTH_SECRET:$a, ENCRYPTION_KEY:$e, DATABASE_URL:$d, SMTP_USER:$su, SMTP_PASSWORD:$sp}')" >/dev/null
aws secretsmanager put-secret-value --secret-id "sca/${ENTORNO}/${CLIENTE}/migracion" \
  --secret-string "$(jq -n --arg m "$(url "${DB}_owner" "$OWNER_PW")" '{MIGRATE_DATABASE_URL:$m}')" >/dev/null
aws secretsmanager put-secret-value --secret-id "sca/${ENTORNO}/${CLIENTE}/respaldo" \
  --secret-string "$(jq -n --arg p "$BK_PW" --arg i "${BACKUP_RESTORE_IDENTITY:-}" '{PGPASSWORD:$p, BACKUP_RESTORE_IDENTITY:$i}')" >/dev/null
unset OWNER_PW APP_PW RO_PW BK_PW ADMIN_PW PGPASSWORD

cat <<MSG
✓ Base y secretos listos para ${CLIENTE}.
Siguientes pasos (runbooks/05_alta_cliente.md):
  1. (La tarea de respaldo ya usa ${DB}_backup.)
  2. Corre el primer despliegue: infra/scripts/desplegar.sh ${ENTORNO} --cliente ${CLIENTE} --app … --respaldo …
  3. Arranque (primer administrador): tarea ECS "<prefijo>-${CLIENTE}-bootstrap" con
     ADMIN_USERNAME=${ADMIN_USER} ADMIN_EMAIL=${ADMIN_EMAIL} y ADMIN_PASSWORD temporal (override de entorno).
  4. Guarda ENCRYPTION_KEY también en la bóveda corporativa (sin ella no se descifran los datos).
MSG
