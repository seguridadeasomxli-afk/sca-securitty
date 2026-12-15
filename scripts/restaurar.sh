#!/usr/bin/env bash
# Restaura un respaldo de la BD creado por pg_dump --format=custom.
# Uso: bash scripts/restaurar.sh respaldos/sca-AAAAMMDDTHHMMSSZ.dump
# ¡Reemplaza TODOS los datos actuales! Detén la app antes (docker compose stop app).
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:?Indica el archivo .dump a restaurar}"
[ -f "$FILE" ] || { echo "No existe $FILE"; exit 1; }
read -r -p "Esto reemplaza la BD 'sca' con $FILE. Escribe RESTAURAR para continuar: " OK
[ "$OK" = "RESTAURAR" ] || { echo "Cancelado"; exit 1; }
docker compose exec -T postgres pg_restore -U sca -d sca --clean --if-exists --no-owner --single-transaction < "$FILE"
echo "Restauración completa. Inicia la app: docker compose start app"
