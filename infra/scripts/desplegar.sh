#!/usr/bin/env bash
# Despliegue sin tiempo fuera en AWS (opción principal). Lo usa .github/workflows/deploy.yml y
# también puede correrlo un administrador con credenciales del ambiente.
#
#   desplegar.sh <staging|produccion> --app <repo@sha256:…> --respaldo <repo@sha256:…> [--cliente <id>]
#   desplegar.sh <staging|produccion> --reversion [--cliente <id>]
#
# Por cada cliente (celda): 1) respaldo inmediato y verificado, 2) migración con el rol dueño en
# una tarea de un solo uso, 3) revisión nueva del servicio (ECS arranca las tareas nuevas, espera
# que estén sanas y luego retira las viejas; si fallan, el circuit breaker regresa solo),
# 4) guarda la imagen anterior para revertir con un comando. Requiere aws CLI v2 y jq.
set -euo pipefail

ENTORNO="${1:-}"; shift || true
[[ "$ENTORNO" == "staging" || "$ENTORNO" == "produccion" ]] || { echo "Uso: $0 <staging|produccion> …" >&2; exit 2; }
APP="" RESPALDO="" CLIENTE="" REVERSION=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --app) APP="$2"; shift 2 ;;
    --respaldo) RESPALDO="$2"; shift 2 ;;
    --cliente) CLIENTE="$2"; shift 2 ;;
    --reversion) REVERSION=true; shift ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
done
if ! $REVERSION; then
  [[ "$APP" =~ @sha256:[0-9a-f]{64}$ && "$RESPALDO" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "Las imágenes deben ir por digest (repo@sha256:…)" >&2; exit 2; }
fi

log() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"; }
CFG=$(aws ssm get-parameter --name "/sca/${ENTORNO}/config" --query Parameter.Value --output text)
CLUSTER=$(jq -r .cluster <<<"$CFG")
SUBREDES=$(jq -r '.subredes | join(",")' <<<"$CFG")
IP_PUBLICA=$(jq -r 'if .ip_publica then "ENABLED" else "DISABLED" end' <<<"$CFG")
SG_BD=$(jq -r .sg_acceso_bd <<<"$CFG")
CLIENTES=$(jq -r '.clientes | keys[]' <<<"$CFG")
[[ -n "$CLIENTE" ]] && CLIENTES="$CLIENTE"

# Registra una revisión nueva de la familia con otra imagen (misma configuración endurecida)
nueva_revision() {
  local familia="$1" imagen="$2"
  aws ecs describe-task-definition --task-definition "$familia" --query taskDefinition --output json |
    jq --arg img "$imagen" '.containerDefinitions[0].image = $img
      | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities, .registeredAt, .registeredBy, .deregisteredAt)' >/tmp/td.json
  aws ecs register-task-definition --cli-input-json file:///tmp/td.json --query taskDefinition.taskDefinitionArn --output text
}

# Corre una tarea de un solo uso y falla si su contenedor no termina con 0
tarea_unica() {
  local td="$1" sg="$2" override="${3:-}" arn code
  local red="awsvpcConfiguration={subnets=[${SUBREDES}],securityGroups=[${sg},${SG_BD}],assignPublicIp=${IP_PUBLICA}}"
  if [[ -n "$override" ]]; then
    arn=$(aws ecs run-task --cluster "$CLUSTER" --launch-type FARGATE --task-definition "$td" \
      --network-configuration "$red" --overrides "$override" --query 'tasks[0].taskArn' --output text)
  else
    arn=$(aws ecs run-task --cluster "$CLUSTER" --launch-type FARGATE --task-definition "$td" \
      --network-configuration "$red" --query 'tasks[0].taskArn' --output text)
  fi
  aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$arn"
  code=$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$arn" --query 'tasks[0].containers[0].exitCode' --output text)
  [[ "$code" == "0" ]] || { log "✗ $td terminó con código $code (bitácora: $(jq -r .log_group <<<"$CFG"))"; return 1; }
}

for c in $CLIENTES; do
  C=$(jq -c --arg c "$c" '.clientes[$c]' <<<"$CFG")
  [[ "$C" != "null" ]] || { echo "Cliente desconocido: $c" >&2; exit 2; }
  SG=$(jq -r .sg <<<"$C"); SVC=$(jq -r .servicio_app <<<"$C"); SVC_R=$(jq -r .servicio_respaldo <<<"$C")
  F_APP=$(jq -r .familias.app <<<"$C"); F_MIG=$(jq -r .familias.migrar <<<"$C"); F_RES=$(jq -r .familias.respaldo <<<"$C")
  PARAM="/sca/${ENTORNO}/${c}/imagen-anterior"
  ACTUAL_TD=$(aws ecs describe-services --cluster "$CLUSTER" --services "$SVC" --query 'services[0].taskDefinition' --output text)
  ACTUAL=$(aws ecs describe-task-definition --task-definition "$ACTUAL_TD" --query 'taskDefinition.containerDefinitions[0].image' --output text)

  if $REVERSION; then
    APP_C=$(aws ssm get-parameter --name "$PARAM" --query Parameter.Value --output text)
    log "[$c] reversión a $APP_C (sin migraciones: el esquema es compatible hacia atrás, runbooks/01)"
  else
    APP_C="$APP"
    log "[$c] 1/4 respaldo previo verificado"
    tarea_unica "$F_RES" "$SG" '{"containerOverrides":[{"name":"respaldo","command":["--una-vez"]}]}'
    log "[$c] 2/4 migraciones"
    tarea_unica "$(nueva_revision "$F_MIG" "$APP_C")" "$SG"
  fi

  log "[$c] 3/4 actualización gradual del servicio"
  TD=$(nueva_revision "$F_APP" "$APP_C")
  aws ecs update-service --cluster "$CLUSTER" --service "$SVC" --task-definition "$TD" >/dev/null
  aws ecs wait services-stable --cluster "$CLUSTER" --services "$SVC"
  FINAL=$(aws ecs describe-services --cluster "$CLUSTER" --services "$SVC" --query 'services[0].taskDefinition' --output text)
  if [[ "$FINAL" != "$TD" ]]; then
    log "✗ [$c] ECS revirtió solo el despliegue (tareas nuevas no sanas). Revisa la bitácora."
    exit 1
  fi
  [[ "$ACTUAL" != "$APP_C" ]] && aws ssm put-parameter --name "$PARAM" --type String --overwrite --value "$ACTUAL" >/dev/null

  if ! $REVERSION; then
    log "[$c] 4/4 servicio de respaldo"
    aws ecs update-service --cluster "$CLUSTER" --service "$SVC_R" --task-definition "$(nueva_revision "$F_RES" "$RESPALDO")" >/dev/null
  fi
  log "✓ [$c] $(jq -r .host <<<"$C") con $APP_C"
done
