#!/usr/bin/env bash
# Restaura un respaldo de la BD (pg_dump --format=custom), cifrado con age o sin cifrar.
# Uso:
#   bash scripts/restaurar.sh respaldos/sca-AAAAMMDDTHHMMSSZ.dump
#   bash scripts/restaurar.sh respaldos/sca-AAAAMMDDTHHMMSSZ.dump.age llave-maestra.txt
# Producción: COMPOSE_FILE=docker-compose.prod.yml PG_RESTORE_USER=postgres PG_RESTORE_ROLE=sca_owner \
#   bash scripts/restaurar.sh … (con --env-file vía COMPOSE_ENV_FILE=.env.prod)
# ¡Reemplaza TODOS los datos actuales! Detén la app antes (docker compose stop app).
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:?Indica el archivo .dump o .dump.age a restaurar}"
KEY="${2:-}"
[ -f "$FILE" ] || { echo "No existe $FILE"; exit 1; }
USER_PG="${PG_RESTORE_USER:-sca}"
ROLE_PG="${PG_RESTORE_ROLE:-$USER_PG}"
DC=(docker compose)
[ -n "${COMPOSE_ENV_FILE:-}" ] && DC+=(--env-file "$COMPOSE_ENV_FILE")

if [ -f "$FILE.json" ]; then
  want=$(node -e "console.log(require('./$FILE.json').sha256)" 2>/dev/null || true)
  have=$( (sha256sum "$FILE" 2>/dev/null || shasum -a 256 "$FILE") | cut -d' ' -f1)
  [ -z "$want" ] || [ "$want" = "$have" ] || { echo "El hash no coincide con el manifiesto: archivo alterado o incompleto"; exit 1; }
  echo "Hash verificado contra el manifiesto."
fi

read -r -p "Esto reemplaza la BD 'sca' con $FILE. Escribe RESTAURAR para continuar: " OK
[ "$OK" = "RESTAURAR" ] || { echo "Cancelado"; exit 1; }

restore() {
  "${DC[@]}" exec -T postgres pg_restore -U "$USER_PG" -d sca --role="$ROLE_PG" --clean --if-exists --no-owner --single-transaction --exit-on-error
}
case "$FILE" in
  *.age)
    [ -f "$KEY" ] || { echo "Para un respaldo cifrado indica el archivo de la llave age (privada)"; exit 1; }
    # Descifra con la imagen de respaldos (no requiere instalar age)
    # con el usuario de quien restaura (lee archivos 0600), sin red, montajes de solo lectura
    docker run --rm -i --network none --user "$(id -u 2>/dev/null || echo 0):$(id -g 2>/dev/null || echo 0)" -v "$(cd "$(dirname "$FILE")" && pwd)/$(basename "$FILE"):/in.age:ro" -v "$(cd "$(dirname "$KEY")" && pwd)/$(basename "$KEY"):/llave.txt:ro" \
      --entrypoint node "${SCA_BACKUP_IMAGE:-sca-backup:local}" /opt/respaldo/descifrar.mjs /in.age /llave.txt | restore
    ;;
  *) restore < "$FILE" ;;
esac
echo "Restauración completa. Inicia la app: docker compose start app"
