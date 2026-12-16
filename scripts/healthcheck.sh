#!/usr/bin/env bash
# Verificación externa de una instalación (después de cada despliegue y en el monitoreo).
#   bash scripts/healthcheck.sh https://piloto.scasystem.mx
# Revisa: /api/health, encabezados de seguridad, versión TLS, días para que venza el certificado,
# métodos HTTP no permitidos (SEC-031), security.txt y que el login responda. Sale con 1 si algo falla.
set -uo pipefail
URL="${1:?Uso: $0 https://cliente.dominio}"
URL="${URL%/}"
HOST=$(sed -E 's#https?://([^/:]+).*#\1#' <<<"$URL")
PUERTO=$(sed -nE 's#https?://[^/:]+:([0-9]+).*#\1#p' <<<"$URL"); PUERTO="${PUERTO:-443}"
# Solo para probar una instalación local con certificado propio: SCA_HC_INSEGURO=1
CURL=(curl -s --max-time 10); [[ "${SCA_HC_INSEGURO:-}" == "1" ]] && CURL+=(-k)
FALLAS=0
ok() { printf '  ✓ %s\n' "$*"; }
mal() { printf '  ✗ %s\n' "$*"; FALLAS=$((FALLAS + 1)); }

echo "SCA · verificación de ${URL} ($(date -u +%Y-%m-%dT%H:%M:%SZ))"

code=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$URL/api/health")
[[ "$code" == "200" ]] && ok "salud /api/health = 200" || mal "salud /api/health = $code"

HDR=$("${CURL[@]}" -I "$URL/login" | tr -d '\r')
for h in "strict-transport-security" "content-security-policy" "x-content-type-options: nosniff" \
         "referrer-policy" "permissions-policy" "cross-origin-opener-policy"; do
  grep -qi "^${h}" <<<"$HDR" && ok "encabezado ${h%%:*}" || mal "falta encabezado ${h%%:*}"
done
grep -qi '^x-powered-by' <<<"$HDR" && mal "expone X-Powered-By" || ok "sin X-Powered-By"

if command -v openssl >/dev/null; then
  CERT=$(echo | openssl s_client -servername "$HOST" -connect "$HOST:$PUERTO" 2>/dev/null)
  fin=$(openssl x509 -noout -enddate <<<"$CERT" 2>/dev/null | cut -d= -f2)
  if [[ -n "$fin" ]]; then
    dias=$(( ( $(date -d "$fin" +%s) - $(date +%s) ) / 86400 ))
    (( dias >= 14 )) && ok "certificado vence en ${dias} días" || mal "certificado vence en ${dias} días (renovar)"
  else
    mal "no se pudo leer el certificado"
  fi
  echo | openssl s_client -servername "$HOST" -connect "$HOST:$PUERTO" -tls1_1 >/dev/null 2>&1 \
    && mal "acepta TLS 1.1" || ok "rechaza TLS 1.1"
fi

for m in TRACE PUT DELETE PATCH OPTIONS PROPFIND; do
  c=$("${CURL[@]}" -o /dev/null -w '%{http_code}' -X "$m" "$URL/")
  [[ "$c" =~ ^(403|405)$ ]] && ok "método $m bloqueado ($c)" || mal "método $m respondió $c (esperado 403/405)"
done

c=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$URL/.well-known/security.txt")
[[ "$c" == "200" ]] && ok "security.txt publicado" || mal "security.txt = $c"
c=$("${CURL[@]}" -o /dev/null -w '%{http_code}' "$URL/login")
[[ "$c" == "200" ]] && ok "login responde" || mal "login = $c"

echo
if (( FALLAS )); then echo "Resultado: ${FALLAS} falla(s)"; exit 1; fi
echo "Resultado: todo en orden"
