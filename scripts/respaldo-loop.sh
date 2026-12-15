#!/bin/sh
# Respaldo periódico de PostgreSQL (se ejecuta dentro del servicio "backup" de docker compose).
# Formato custom de pg_dump (comprimido, restaurable con pg_restore). Ver README › Respaldos.
set -eu
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
DIR="${BACKUP_DIR:-/backups}"
mkdir -p "$DIR"

while true; do
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  FILE="$DIR/sca-$STAMP.dump"
  if pg_dump --format=custom --no-owner --file="$FILE.tmp"; then
    mv "$FILE.tmp" "$FILE"
    echo "[respaldo] $(date -u +%FT%TZ) OK $FILE ($(du -h "$FILE" | cut -f1))"
  else
    rm -f "$FILE.tmp"
    echo "[respaldo] $(date -u +%FT%TZ) ERROR al respaldar" >&2
  fi
  # Retención: borra respaldos con más de KEEP_DAYS días
  find "$DIR" -name 'sca-*.dump' -type f -mtime "+$KEEP_DAYS" -print -delete | sed 's/^/[respaldo] eliminado /'
  sleep "$((INTERVAL_HOURS * 3600))"
done
