#!/usr/bin/env bash
# Respaldo manual inmediato de la BD y de las evidencias a ./respaldos/ (docker compose).
# Uso: bash scripts/respaldo.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p respaldos
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
docker compose exec -T postgres pg_dump -U sca -d sca --format=custom --no-owner > "respaldos/sca-$STAMP.dump"
echo "BD → respaldos/sca-$STAMP.dump"
# Evidencias (fotos y firmas) del volumen "evidencias", solo si el contenedor app existe
if docker compose ps --status running --services 2>/dev/null | grep -qx app; then
  docker compose exec -T app tar -czf - -C /app/storage . > "respaldos/evidencias-$STAMP.tar.gz"
  echo "Evidencias → respaldos/evidencias-$STAMP.tar.gz"
else
  echo "(app no está corriendo en Docker: copia la carpeta STORAGE_LOCAL_DIR manualmente)"
fi
