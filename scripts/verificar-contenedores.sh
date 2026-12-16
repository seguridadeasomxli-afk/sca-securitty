#!/usr/bin/env bash
# Verificación de la pila de PRODUCCIÓN endurecida (SEC-017, D-S25).
# Levanta docker-compose.prod.yml con secretos aleatorios en un proyecto aislado, comprueba
# los controles de cada contenedor y lo apaga (borra sus volúmenes de prueba).
# Uso: bash scripts/verificar-contenedores.sh [archivo-reporte.md]
#   SCA_IMAGE=imagen:tag  usa una imagen ya construida (si no, construye sca-app:verif)
set -uo pipefail
cd "$(dirname "$0")/.."
REPORT="${1:-}"
PROJECT=sca-verif
WORK="$(mktemp -d)"
ENVF="$WORK/.env.prod"
FAILS=0
OUT=""

say() { OUT+="$1"$'\n'; echo "$1"; }
ok() { say "| $1 | $2 | OK |"; }
bad() { say "| $1 | $2 | **FALLA** |"; FAILS=$((FAILS + 1)); }
check() { if eval "$3" >/dev/null 2>&1; then ok "$1" "$2"; else bad "$1" "$2"; fi; }
rnd() { node -e "console.log(require('crypto').randomBytes(${1:-32}).toString('${2:-base64url}'))"; }

cleanup() {
  docker compose -p "$PROJECT" -f docker-compose.prod.yml --env-file "$ENVF" down -v --remove-orphans >/dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT

export SCA_IMAGE="${SCA_IMAGE:-sca-app:verif}"
cat > "$ENVF" <<ENV
SCA_DOMAIN=localhost
POSTGRES_PASSWORD=$(rnd)
DB_OWNER_PASSWORD=$(rnd)
DB_APP_PASSWORD=$(rnd)
DB_READONLY_PASSWORD=$(rnd)
REDIS_PASSWORD=$(rnd)
AUTH_SECRET=$(rnd 48)
ENCRYPTION_KEY=$(rnd 32 base64)
AUTH_TRUST_HOST=true
SCA_SECURITY_CONTACT=mailto:seguridad@example.com
SCA_SCHEDULER=off
SCA_IMAGE=$SCA_IMAGE
ENV
export SCA_ENV_FILE="$ENVF"
DC=(docker compose -p "$PROJECT" -f docker-compose.prod.yml --env-file "$ENVF")
if [ "$SCA_IMAGE" = "sca-app:verif" ]; then
  echo "Construyendo imagen..."
  "${DC[@]}" build app >/dev/null || { echo "No se pudo construir la imagen"; exit 1; }
fi
echo "Levantando pila..."
if ! "${DC[@]}" up -d postgres redis app proxy backup >"$WORK/up.log" 2>&1; then cat "$WORK/up.log"; "${DC[@]}" logs --tail 40; exit 1; fi

echo -n "Esperando a la app"
for _ in $(seq 1 60); do
  st=$(docker inspect -f '{{.State.Health.Status}}' "${PROJECT}-app-1" 2>/dev/null)
  [ "$st" = "healthy" ] && break
  echo -n "."; sleep 3
done
echo

say "# Verificación de contenedores de producción (SEC-017)"
say ""
say "Fecha: $(date -u +%FT%TZ) · Imagen: \`$SCA_IMAGE\` ($(docker image inspect -f '{{.Id}}' "$SCA_IMAGE" | cut -c1-19))"
say ""
say "| Contenedor | Control | Resultado |"
say "|---|---|---|"

APP="${PROJECT}-app-1"
check app "Estado de salud healthy" "[ \"\$(docker inspect -f '{{.State.Health.Status}}' $APP)\" = healthy ]"
check app "Usuario no root (65532)" "[ \"\$(docker inspect -f '{{.Config.User}}' $APP)\" = 65532:65532 ]"
check app "Proceso corre con UID 65532" "docker exec $APP /nodejs/bin/node -e 'process.exit(process.getuid()===65532?0:1)'"
check app "Sin shell en la imagen" "! docker exec $APP sh -c true"
check app "Sin npm en la imagen" "! docker exec $APP /nodejs/bin/node -e 'require.resolve(\"npm\")'"
check app "Sistema de archivos raíz de solo lectura" "docker exec $APP /nodejs/bin/node -e 'try{require(\"fs\").writeFileSync(\"/app/x\",\"1\");process.exit(1)}catch(e){process.exit(e.code===\"EROFS\"?0:1)}'"
check app "El código es de root: la app no puede modificarlo" "docker exec $APP /nodejs/bin/node -e 'try{require(\"fs\").accessSync(\"/app/server.js\",2);process.exit(1)}catch{process.exit(0)}'"
check app "Evidencias escribibles (volumen)" "docker exec $APP /nodejs/bin/node -e 'require(\"fs\").writeFileSync(\"/app/storage/.w\",\"1\");require(\"fs\").unlinkSync(\"/app/storage/.w\")'"
for c in postgres redis app proxy backup; do
  n="${PROJECT}-${c}-1"
  check "$c" "Solo lectura (read_only)" "[ \"\$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' $n)\" = true ]"
  check "$c" "cap_drop ALL" "docker inspect -f '{{.HostConfig.CapDrop}}' $n | grep -q ALL"
  check "$c" "no-new-privileges" "docker inspect -f '{{.HostConfig.SecurityOpt}}' $n | grep -q no-new-privileges"
  check "$c" "Límite de procesos" "[ \"\$(docker inspect -f '{{.HostConfig.PidsLimit}}' $n)\" -gt 0 ]"
  check "$c" "Bitácora rotada" "docker inspect -f '{{.HostConfig.LogConfig.Config}}' $n | grep -q max-size"
done
for c in postgres redis proxy backup; do
  n="${PROJECT}-${c}-1"
  check "$c" "Imagen fijada por digest" "docker inspect -f '{{.Config.Image}}' $n | grep -q '@sha256:'"
done
check postgres "Sin puertos publicados" "[ -z \"\$(docker port ${PROJECT}-postgres-1)\" ]"
check redis "Sin puertos publicados" "[ -z \"\$(docker port ${PROJECT}-redis-1)\" ]"
check app "Sin puertos publicados" "[ -z \"\$(docker port $APP)\" ]"
check redis "Exige contraseña" "docker exec ${PROJECT}-redis-1 redis-cli ping | grep -q NOAUTH"
check proxy "HTTPS responde /api/health" "curl -skf --max-time 10 https://localhost/api/health"
check proxy "HTTP redirige a HTTPS" "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://localhost/ | grep -qE '30[18]'"
check proxy "HSTS presente" "curl -skI --max-time 10 https://localhost/login | grep -qi strict-transport-security"
check data "Red de datos sin salida a internet" "[ \"\$(docker network inspect -f '{{.Internal}}' ${PROJECT}_data)\" = true ]"
check app "Migraciones aplicadas al arrancar" "[ \"\$(docker exec ${PROJECT}-postgres-1 psql -U postgres -d sca -tAc 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL')\" -gt 0 ]"
check app "La app se conecta como sca_app (mínimo privilegio)" "docker exec ${PROJECT}-postgres-1 psql -U postgres -d sca -tAc \"SELECT 1 FROM pg_stat_activity WHERE usename='sca_app'\" | grep -q 1"
check proxy "Inicio de sesión responde 200 con CSP" "curl -skI --max-time 15 https://localhost/login | grep -qi content-security-policy"
check app "Arrancó sin errores de configuración" "! docker logs $APP 2>&1 | grep -q '\"level\":\"error\"'"

say ""
if [ "$FAILS" -eq 0 ]; then say "**Resultado: todos los controles pasan.**"; else say "**Resultado: $FAILS control(es) fallan.**"; fi
[ -n "$REPORT" ] && printf '%s' "$OUT" > "$REPORT"
[ "$FAILS" -eq 0 ]
