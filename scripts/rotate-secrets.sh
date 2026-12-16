#!/usr/bin/env bash
# Rotación de secretos (runbooks/03_rotacion_secretos.md). Los valores nuevos se generan aquí y se
# escriben DIRECTO al gestor de secretos; nunca se imprimen ni se guardan en archivos.
#
# Opción principal (AWS, Secrets Manager):
#   rotate-secrets.sh aws db-app      <entorno> <cliente>   contraseña del rol <base>_app
#   rotate-secrets.sh aws db-owner    <entorno> <cliente>   contraseña del dueño del esquema
#   rotate-secrets.sh aws db-backup   <entorno> <cliente>   contraseña del rol <base>_backup
#   rotate-secrets.sh aws auth-secret <entorno> <cliente>   AUTH_SECRET (cierra todas las sesiones)
#   rotate-secrets.sh aws ses         <entorno>             llave SMTP de SES para todas las celdas
#   rotate-secrets.sh aws origen      <entorno>             encabezado secreto Cloudflare → ALB
# Opción económica / servidor del cliente (docker compose):
#   rotate-secrets.sh compose db-app                        en el servidor, en /opt/sca
#
# ENCRYPTION_KEY NO se rota con este script: descifra los datos personales ya guardados (D-S16).
# Cambiarla exige re-cifrar (npm run db:encrypt-fields con ambas llaves) en una ventana planeada.
set -euo pipefail
MODO="${1:-}"; QUE="${2:-}"; ENTORNO="${3:-}"; CLIENTE="${4:-}"
pw() { openssl rand -hex 24; }
b64() { openssl rand -base64 32 | tr -d '\n'; }

secreto_get() { aws secretsmanager get-secret-value --secret-id "$1" --query SecretString --output text; }
secreto_set() { # <id> <clave> <valor>   (conserva las demás claves del JSON)
  local actual; actual=$(secreto_get "$1" 2>/dev/null || echo '{}')
  aws secretsmanager put-secret-value --secret-id "$1" --secret-string "$(jq --arg k "$2" --arg v "$3" '.[$k]=$v' <<<"$actual")" >/dev/null
}
psql_admin() { # ejecuta SQL en RDS con el usuario administrado (RDS_HOST, RDS_SECRETO_ADMIN)
  : "${RDS_HOST:?Define RDS_HOST}" "${RDS_SECRETO_ADMIN:?Define RDS_SECRETO_ADMIN}"
  PGPASSWORD=$(secreto_get "$RDS_SECRETO_ADMIN" | jq -r .password) PGSSLMODE=require \
    psql -h "$RDS_HOST" -U sca_admin -d postgres -v ON_ERROR_STOP=1 -q "$@"
}
reiniciar_app() { # despliegue forzado: tareas nuevas leen el secreto, sin tiempo fuera
  local cfg cluster svc
  cfg=$(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text)
  cluster=$(jq -r .cluster <<<"$cfg")
  for svc in $(jq -r --arg c "${1:-}" '.clientes | to_entries[] | select($c == "" or .key == $c) | .value.servicio_app, .value.servicio_respaldo' <<<"$cfg"); do
    aws ecs update-service --cluster "$cluster" --service "$svc" --force-new-deployment >/dev/null
    echo "  ↻ $svc"
  done
}
url_con() { # reemplaza la contraseña en una URL postgresql:// conservando el resto
  python3 -c 'import sys,urllib.parse as u; p=u.urlsplit(sys.argv[1]); n=p._replace(netloc=f"{p.username}:{u.quote(sys.argv[2],safe=\"\")}@{p.hostname}:{p.port or 5432}"); print(u.urlunsplit(n))' "$1" "$2"
}
smtp_desde_llave() { # contraseña SMTP de SES a partir de la llave secreta IAM (algoritmo documentado por AWS)
  python3 - "$1" "$2" <<'PY'
import base64, hashlib, hmac, sys
secret, region = sys.argv[1], sys.argv[2]
def s(k, m): return hmac.new(k, m.encode(), hashlib.sha256).digest()
sig = s(("AWS4" + secret).encode(), "11111111")
for part in (region, "ses", "aws4_request", "SendRawEmail"):
    sig = s(sig, part)
print(base64.b64encode(bytes([0x04]) + sig).decode())
PY
}

case "$MODO:$QUE" in
  aws:db-app|aws:db-owner|aws:db-backup)
    [[ -n "$CLIENTE" ]] || { echo "Falta <cliente>" >&2; exit 2; }
    DB="sca_${CLIENTE//-/_}"; NUEVA=$(pw)
    case "$QUE" in
      db-app)    ROL="${DB}_app";    ID="sca/${ENTORNO}/${CLIENTE}/app";       CLAVE=DATABASE_URL ;;
      db-owner)  ROL="${DB}_owner";  ID="sca/${ENTORNO}/${CLIENTE}/migracion"; CLAVE=MIGRATE_DATABASE_URL ;;
      db-backup) ROL="${DB}_backup"; ID="sca/${ENTORNO}/${CLIENTE}/respaldo";  CLAVE=PGPASSWORD ;;
    esac
    psql_admin -c "ALTER ROLE \"${ROL}\" PASSWORD '${NUEVA}'"
    if [[ "$CLAVE" == PGPASSWORD ]]; then secreto_set "$ID" "$CLAVE" "$NUEVA"
    else secreto_set "$ID" "$CLAVE" "$(url_con "$(secreto_get "$ID" | jq -r ".${CLAVE}")" "$NUEVA")"; fi
    unset NUEVA
    echo "✓ ${ROL} rotada; reiniciando tareas"; reiniciar_app "$CLIENTE" ;;
  aws:auth-secret)
    secreto_set "sca/${ENTORNO}/${CLIENTE}/app" AUTH_SECRET "$(b64)"
    echo "✓ AUTH_SECRET rotado (todas las sesiones se cierran)"; reiniciar_app "$CLIENTE" ;;
  aws:ses)
    USUARIO="$(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text | jq -r .cluster)-ses-smtp"
    VIEJAS=$(aws iam list-access-keys --user-name "$USUARIO" --query 'AccessKeyMetadata[].AccessKeyId' --output text)
    LLAVE=$(aws iam create-access-key --user-name "$USUARIO" --query AccessKey --output json)
    ID_LLAVE=$(jq -r .AccessKeyId <<<"$LLAVE"); SMTP_PW=$(smtp_desde_llave "$(jq -r .SecretAccessKey <<<"$LLAVE")" "${AWS_REGION:-mx-central-1}"); unset LLAVE
    for c in $(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text | jq -r '.clientes | keys[]'); do
      secreto_set "sca/${ENTORNO}/${c}/app" SMTP_USER "$ID_LLAVE"
      secreto_set "sca/${ENTORNO}/${c}/app" SMTP_PASSWORD "$SMTP_PW"
    done
    unset SMTP_PW; reiniciar_app ""
    echo "✓ Llave SMTP nueva activa. Cuando confirmes que llegan correos, desactiva las anteriores:"
    for v in $VIEJAS; do echo "  aws iam update-access-key --user-name $USUARIO --access-key-id $v --status Inactive"; done ;;
  aws:origen)
    secreto_set "sca/plataforma/origen" X_ORIGEN_SCA "$(openssl rand -hex 32)"
    echo "✓ Valor nuevo guardado en sca/plataforma/origen. Aplica Terraform en producción y staging:"
    echo "  export TF_VAR_secreto_origen=\$(aws secretsmanager get-secret-value --secret-id sca/plataforma/origen --query SecretString --output text | jq -r .X_ORIGEN_SCA)"
    echo "  (aplica primero las reglas del ALB y enseguida la zona de Cloudflare: el corte dura segundos)" ;;
  compose:db-app)
    cd /opt/sca
    ENV=/etc/sca/env.prod; NUEVA=$(pw)
    docker compose -f docker-compose.prod.yml --env-file "$ENV" exec -T postgres \
      psql -U postgres -d sca -v ON_ERROR_STOP=1 -q -c "ALTER ROLE sca_app PASSWORD '${NUEVA}'"
    echo "Actualiza sca_secretos.db_app en ansible-vault con el valor nuevo y vuelve a correr:"
    echo "  ansible-playbook site.yml --tags sca"
    echo "(el valor se escribió en ${ENV}.nueva-db-app con permisos 0600; bórralo tras actualizar el vault)"
    umask 077; printf '%s\n' "$NUEVA" > "${ENV}.nueva-db-app"; unset NUEVA ;;
  *)
    sed -n '2,20p' "$0"; exit 2 ;;
esac
