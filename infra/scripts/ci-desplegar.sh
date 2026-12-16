#!/usr/bin/env bash
# Paso de despliegue que corre en GitHub Actions (.github/workflows/deploy.yml):
#   1) resuelve el digest de cada imagen publicada por seguridad.yml en GHCR para el commit,
#   2) verifica su firma Cosign (identidad: seguridad.yml en main de ESTE repositorio),
#   3) copia el MISMO digest al ECR del ambiente (crane conserva el digest),
#   4) despliega con desplegar.sh y verifica cada cliente con scripts/healthcheck.sh.
#   ci-desplegar.sh <staging|produccion> <sha> [--reversion]
set -euo pipefail
ENTORNO="$1" SHA="$2" REVERSION="${3:-}"
: "${GITHUB_REPOSITORY:?}"
CFG=$(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text)

if [[ "$REVERSION" == "--reversion" ]]; then
  bash infra/scripts/desplegar.sh "$ENTORNO" --reversion
else
  [[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "sha debe ser un commit completo" >&2; exit 2; }
  GHCR="ghcr.io/${GITHUB_REPOSITORY,,}"
  IDENTIDAD="https://github.com/${GITHUB_REPOSITORY}/.github/workflows/seguridad.yml@refs/heads/main"
  REGISTRO=$(jq -r '.ecr["sca-app"]' <<<"$CFG" | cut -d/ -f1)
  aws ecr get-login-password | crane auth login "$REGISTRO" -u AWS --password-stdin
  declare -A DESTINO
  for img in sca-app sca-backup sca-tools; do
    digest=$(crane digest "${GHCR}/${img}:${SHA}")
    cosign verify "${GHCR}/${img}@${digest}" \
      --certificate-identity "$IDENTIDAD" \
      --certificate-oidc-issuer https://token.actions.githubusercontent.com >/dev/null
    echo "✓ firma verificada ${img}@${digest}"
    ecr=$(jq -r --arg i "$img" '.ecr[$i]' <<<"$CFG")
    crane copy "${GHCR}/${img}@${digest}" "${ecr}:${SHA}"
    [[ "$(crane digest "${ecr}:${SHA}")" == "$digest" ]] || { echo "El digest cambió al copiar ${img}" >&2; exit 1; }
    DESTINO[$img]="${ecr}@${digest}"
  done
  bash infra/scripts/desplegar.sh "$ENTORNO" --app "${DESTINO[sca-app]}" --respaldo "${DESTINO[sca-backup]}"
  {
    echo "### Desplegado en ${ENTORNO}"
    for i in "${!DESTINO[@]}"; do echo "- ${i}: \`${DESTINO[$i]}\`"; done
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
fi

FALLA=0
for host in $(jq -r '.clientes[].host' <<<"$CFG"); do
  bash scripts/healthcheck.sh "https://${host}" || FALLA=1
done
exit $FALLA
