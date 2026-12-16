# Celda de un cliente (modelo single-tenant): todo lo que guarda datos de un cliente es suyo y
# está aislado de los demás: base de datos y roles en RDS (los crea infra/scripts/alta-cliente.sh),
# Valkey, bucket de evidencias, llave KMS, secretos, grupo de seguridad y servicio ECS.
terraform {
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

data "aws_caller_identity" "actual" {}

locals {
  nombre = "${var.prefijo}-${var.cliente}"
  cuenta = data.aws_caller_identity.actual.account_id
  url    = "https://${var.hostname}"
}

# ---------------------------------------------------------------- llave del cliente
resource "aws_kms_key" "cliente" {
  description             = "SCA ${local.nombre}: evidencias, Valkey y secretos"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}

resource "aws_kms_alias" "cliente" {
  name          = "alias/${local.nombre}"
  target_key_id = aws_kms_key.cliente.key_id
}

# ---------------------------------------------------------------- secretos
# Terraform crea los contenedores; los VALORES los escribe infra/scripts/alta-cliente.sh
# (y scripts/rotate-secrets.sh), así no quedan en el estado de Terraform.
resource "aws_secretsmanager_secret" "app" {
  name        = "sca/${var.entorno}/${var.cliente}/app"
  description = "AUTH_SECRET, ENCRYPTION_KEY, DATABASE_URL (sca_app), SMTP_USER, SMTP_PASSWORD"
  kms_key_id  = aws_kms_key.cliente.arn
}

resource "aws_secretsmanager_secret" "migracion" {
  name        = "sca/${var.entorno}/${var.cliente}/migracion"
  description = "MIGRATE_DATABASE_URL (rol dueño del esquema; solo tareas de migración y herramientas)"
  kms_key_id  = aws_kms_key.cliente.arn
}

resource "aws_secretsmanager_secret" "respaldo" {
  name        = "sca/${var.entorno}/${var.cliente}/respaldo"
  description = "PGPASSWORD (sca_backup) y BACKUP_RESTORE_IDENTITY (identidad age DE PRUEBA)"
  kms_key_id  = aws_kms_key.cliente.arn
}

# El token de Valkey sí lo genera Terraform (ElastiCache lo necesita al crear el grupo);
# el estado está cifrado con KMS y solo lo leen los administradores de la plataforma.
resource "random_password" "valkey" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "redis" {
  name        = "sca/${var.entorno}/${var.cliente}/redis"
  description = "REDIS_URL (rediss://, con token)"
  kms_key_id  = aws_kms_key.cliente.arn
}

resource "aws_secretsmanager_secret_version" "redis" {
  secret_id = aws_secretsmanager_secret.redis.id
  secret_string = jsonencode({
    REDIS_URL = "rediss://:${random_password.valkey.result}@${aws_elasticache_replication_group.this.primary_endpoint_address}:6379"
  })
}

# ---------------------------------------------------------------- red
resource "aws_security_group" "tareas" {
  name        = "${local.nombre}-tareas"
  description = "Tareas de ${var.cliente}: entrada solo desde el ALB"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "tareas_alb" {
  security_group_id            = aws_security_group.tareas.id
  referenced_security_group_id = var.alb_sg_id
  ip_protocol                  = "tcp"
  from_port                    = 3000
  to_port                      = 3000
}

resource "aws_vpc_security_group_egress_rule" "tareas_https" {
  security_group_id = aws_security_group.tareas.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "ECR, Secrets Manager, S3, CloudWatch, correo de seguridad"
}

resource "aws_vpc_security_group_egress_rule" "tareas_smtp" {
  security_group_id = aws_security_group.tareas.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 587
  to_port           = 587
  description       = "SES SMTP (STARTTLS)"
}

resource "aws_vpc_security_group_egress_rule" "tareas_valkey" {
  security_group_id            = aws_security_group.tareas.id
  referenced_security_group_id = aws_security_group.valkey.id
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
}

resource "aws_security_group" "valkey" {
  name        = "${local.nombre}-valkey"
  description = "Valkey de ${var.cliente}: solo desde sus tareas"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "valkey" {
  security_group_id            = aws_security_group.valkey.id
  referenced_security_group_id = aws_security_group.tareas.id
  ip_protocol                  = "tcp"
  from_port                    = 6379
  to_port                      = 6379
}

# ---------------------------------------------------------------- Valkey (Redis)
resource "aws_elasticache_subnet_group" "this" {
  name       = local.nombre
  subnet_ids = var.subredes_datos
}

resource "aws_elasticache_parameter_group" "this" {
  name   = "${local.nombre}-valkey8"
  family = "valkey8"
  # BullMQ (reportes programados) exige que no se desalojen llaves
  parameter {
    name  = "maxmemory-policy"
    value = "noeviction"
  }
}

resource "aws_elasticache_replication_group" "this" {
  replication_group_id       = local.nombre
  description                = "SCA ${var.cliente}: límites, candados y cola de reportes"
  engine                     = "valkey"
  engine_version             = "8.0"
  node_type                  = var.valkey_nodo
  num_cache_clusters         = var.valkey_nodos
  automatic_failover_enabled = var.valkey_nodos > 1
  multi_az_enabled           = var.valkey_nodos > 1
  parameter_group_name       = aws_elasticache_parameter_group.this.name
  subnet_group_name          = aws_elasticache_subnet_group.this.name
  security_group_ids         = [aws_security_group.valkey.id]
  port                       = 6379
  at_rest_encryption_enabled = true
  kms_key_id                 = aws_kms_key.cliente.arn
  transit_encryption_enabled = true
  auth_token                 = random_password.valkey.result
  snapshot_retention_limit   = 1
  snapshot_window            = "07:00-08:00"
  maintenance_window         = "sun:10:00-sun:11:00"
  auto_minor_version_upgrade = true
  apply_immediately          = false
}

# ---------------------------------------------------------------- evidencias (S3)
resource "aws_s3_bucket" "evidencias" {
  bucket = "${local.nombre}-evidencias-${local.cuenta}"
  lifecycle { prevent_destroy = true }
}

resource "aws_s3_bucket_versioning" "evidencias" {
  bucket = aws_s3_bucket.evidencias.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "evidencias" {
  bucket = aws_s3_bucket.evidencias.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.cliente.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "evidencias" {
  bucket                  = aws_s3_bucket.evidencias.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "evidencias" {
  bucket = aws_s3_bucket.evidencias.id
  rule { object_ownership = "BucketOwnerEnforced" }
}

# La retención de evidencias vigentes la aplica la app (runRetention, aviso de privacidad);
# S3 solo guarda versiones anteriores o borradas el tiempo de recuperación acordado.
resource "aws_s3_bucket_lifecycle_configuration" "evidencias" {
  bucket = aws_s3_bucket.evidencias.id
  rule {
    id     = "versiones-anteriores"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration { noncurrent_days = var.retencion_versiones_dias }
    abort_incomplete_multipart_upload { days_after_initiation = 7 }
  }
  rule {
    id     = "marcadores-huerfanos"
    status = "Enabled"
    filter {}
    expiration { expired_object_delete_marker = true }
  }
}

data "aws_iam_policy_document" "evidencias" {
  statement {
    sid       = "SoloTLS"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.evidencias.arn, "${aws_s3_bucket.evidencias.arn}/*"]
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "evidencias" {
  bucket = aws_s3_bucket.evidencias.id
  policy = data.aws_iam_policy_document.evidencias.json
}

# ---------------------------------------------------------------- IAM
data "aws_iam_policy_document" "ecs_confianza" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.cuenta]
    }
  }
}

# Un rol de ejecución por familia: cada una lee SOLO sus secretos.
locals {
  secretos_por_familia = {
    app       = [aws_secretsmanager_secret.app.arn, aws_secretsmanager_secret.redis.arn]
    migrar    = [aws_secretsmanager_secret.migracion.arn]
    respaldo  = [aws_secretsmanager_secret.respaldo.arn]
    bootstrap = [aws_secretsmanager_secret.migracion.arn, aws_secretsmanager_secret.app.arn]
  }
}

resource "aws_iam_role" "ejecucion" {
  for_each           = local.secretos_por_familia
  name               = "${local.nombre}-${each.key}-ejecucion"
  assume_role_policy = data.aws_iam_policy_document.ecs_confianza.json
}

data "aws_iam_policy_document" "ejecucion" {
  for_each = local.secretos_por_familia
  statement {
    sid       = "Imagenes"
    actions   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"]
    resources = var.ecr_arns
  }
  statement {
    sid       = "TokenECR"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid       = "Bitacora"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:${var.region}:${local.cuenta}:log-group:${var.log_group}:*"]
  }
  statement {
    sid       = "Secretos"
    actions   = ["secretsmanager:GetSecretValue"]
    resources = each.value
  }
  statement {
    sid       = "Descifrar"
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.cliente.arn]
  }
}

resource "aws_iam_role_policy" "ejecucion" {
  for_each = local.secretos_por_familia
  role     = aws_iam_role.ejecucion[each.key].id
  policy   = data.aws_iam_policy_document.ejecucion[each.key].json
}

# Rol de la app en ejecución: solo su bucket de evidencias (sin llaves estáticas, D-S20)
resource "aws_iam_role" "app" {
  name               = "${local.nombre}-app"
  assume_role_policy = data.aws_iam_policy_document.ecs_confianza.json
}

data "aws_iam_policy_document" "app" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["${aws_s3_bucket.evidencias.arn}/*"]
  }
  statement {
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [aws_kms_key.cliente.arn]
  }
}

resource "aws_iam_role_policy" "app" {
  role   = aws_iam_role.app.id
  policy = data.aws_iam_policy_document.app.json
}

# Rol del respaldo: escribe con retención en SU prefijo del bucket inmutable; no puede borrar
resource "aws_iam_role" "respaldo" {
  name               = "${local.nombre}-respaldo"
  assume_role_policy = data.aws_iam_policy_document.ecs_confianza.json
}

data "aws_iam_policy_document" "respaldo" {
  statement {
    actions   = ["s3:PutObject", "s3:PutObjectRetention", "s3:GetObject", "s3:GetObjectRetention"]
    resources = ["${var.bucket_respaldos_arn}/sca/${var.entorno}/${var.cliente}/*"]
  }
  statement {
    actions   = ["s3:ListBucket"]
    resources = [var.bucket_respaldos_arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["sca/${var.entorno}/${var.cliente}/*"]
    }
  }
  statement {
    actions   = ["kms:GenerateDataKey", "kms:Decrypt"]
    resources = [var.kms_respaldos_arn]
  }
}

resource "aws_iam_role_policy" "respaldo" {
  role   = aws_iam_role.respaldo.id
  policy = data.aws_iam_policy_document.respaldo.json
}

# ---------------------------------------------------------------- definiciones de tarea
locals {
  logs = {
    logDriver = "awslogs"
    options = {
      "awslogs-group"         = var.log_group
      "awslogs-region"        = var.region
      "awslogs-stream-prefix" = var.cliente
    }
  }
  # Igual que docker-compose.prod.yml: sistema de archivos de solo lectura, sin capacidades
  endurecido = {
    readonlyRootFilesystem = true
    user                   = "65532:65532"
    linuxParameters        = { initProcessEnabled = true, capabilities = { drop = ["ALL"] } }
    mountPoints = [
      { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false },
      { sourceVolume = "cache", containerPath = "/app/.next/cache", readOnly = false },
    ]
  }
  entorno_app = [
    { name = "NODE_ENV", value = "production" },
    { name = "SCA_DEPLOYMENT", value = "production" },
    { name = "AUTH_URL", value = local.url },
    { name = "APP_URL", value = local.url },
    { name = "AUTH_TRUST_HOST", value = "true" },
    { name = "STORAGE_DRIVER", value = "s3" },
    { name = "S3_REGION", value = var.region },
    { name = "S3_BUCKET", value = aws_s3_bucket.evidencias.bucket },
    { name = "S3_FORCE_PATH_STYLE", value = "false" },
    { name = "SMTP_HOST", value = var.smtp_host },
    { name = "SMTP_PORT", value = "587" },
    { name = "SMTP_FROM", value = var.smtp_from },
    { name = "SCA_SECURITY_CONTACT", value = var.contacto_seguridad },
  ]
  secretos_app = [
    { name = "AUTH_SECRET", valueFrom = "${aws_secretsmanager_secret.app.arn}:AUTH_SECRET::" },
    { name = "ENCRYPTION_KEY", valueFrom = "${aws_secretsmanager_secret.app.arn}:ENCRYPTION_KEY::" },
    { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.app.arn}:DATABASE_URL::" },
    { name = "SMTP_USER", valueFrom = "${aws_secretsmanager_secret.app.arn}:SMTP_USER::" },
    { name = "SMTP_PASSWORD", valueFrom = "${aws_secretsmanager_secret.app.arn}:SMTP_PASSWORD::" },
    { name = "REDIS_URL", valueFrom = "${aws_secretsmanager_secret.redis.arn}:REDIS_URL::" },
  ]
}

# App: nunca recibe la credencial del dueño del esquema; las migraciones corren aparte.
resource "aws_ecs_task_definition" "app" {
  family                   = "${local.nombre}-app"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memoria
  execution_role_arn       = aws_iam_role.ejecucion["app"].arn
  task_role_arn            = aws_iam_role.app.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  volume { name = "tmp" }
  volume { name = "cache" }
  container_definitions = jsonencode([merge(local.endurecido, {
    name         = "app"
    image        = var.imagen_app
    essential    = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    environment  = concat(local.entorno_app, [{ name = "SCA_SKIP_MIGRATIONS", value = "true" }])
    secrets      = local.secretos_app
    healthCheck = {
      command     = ["CMD", "/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 40
    }
    logConfiguration = local.logs
  })])
}

# Migración de un solo uso (runbooks/01): migra con el rol dueño y termina.
resource "aws_ecs_task_definition" "migrar" {
  family                   = "${local.nombre}-migrar"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.ejecucion["migrar"].arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  volume { name = "tmp" }
  volume { name = "cache" }
  container_definitions = jsonencode([merge(local.endurecido, {
    name      = "migrar"
    image     = var.imagen_app
    essential = true
    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "SCA_MIGRATE_ONLY", value = "true" },
    ]
    secrets          = [{ name = "MIGRATE_DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.migracion.arn}:MIGRATE_DATABASE_URL::" }]
    logConfiguration = local.logs
  })])
}

# Herramientas (imagen sca-tools): db:bootstrap del primer administrador y catálogos base.
resource "aws_ecs_task_definition" "bootstrap" {
  family                   = "${local.nombre}-bootstrap"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 1024
  memory                   = 2048
  execution_role_arn       = aws_iam_role.ejecucion["bootstrap"].arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  container_definitions = jsonencode([{
    name        = "bootstrap"
    image       = var.imagen_herramientas
    essential   = true
    command     = ["npm", "run", "db:bootstrap"]
    environment = [{ name = "NODE_ENV", value = "production" }]
    secrets = [
      { name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.migracion.arn}:MIGRATE_DATABASE_URL::" },
      { name = "ENCRYPTION_KEY", valueFrom = "${aws_secretsmanager_secret.app.arn}:ENCRYPTION_KEY::" },
      { name = "AUTH_SECRET", valueFrom = "${aws_secretsmanager_secret.app.arn}:AUTH_SECRET::" },
    ]
    linuxParameters  = { initProcessEnabled = true, capabilities = { drop = ["ALL"] } }
    logConfiguration = local.logs
  }])
}

# Respaldo continuo (deploy/backup): cada hora, cifrado age, copia inmutable a la cuenta de respaldos
resource "aws_ecs_task_definition" "respaldo" {
  family                   = "${local.nombre}-respaldo"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 1024 # la prueba de restauración levanta un PostgreSQL temporal
  execution_role_arn       = aws_iam_role.ejecucion["respaldo"].arn
  task_role_arn            = aws_iam_role.respaldo.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }
  volume { name = "respaldos" }
  volume { name = "trabajo" }
  volume { name = "tmp" }
  container_definitions = jsonencode([{
    name                   = "respaldo"
    image                  = var.imagen_respaldo
    essential              = true
    readonlyRootFilesystem = true
    linuxParameters        = { initProcessEnabled = true, capabilities = { drop = ["ALL"] } }
    mountPoints = [
      { sourceVolume = "respaldos", containerPath = "/backups", readOnly = false },
      { sourceVolume = "trabajo", containerPath = "/trabajo", readOnly = false },
      { sourceVolume = "tmp", containerPath = "/tmp", readOnly = false },
    ]
    environment = [
      { name = "SCA_DEPLOYMENT", value = "production" },
      { name = "PGHOST", value = var.rds_endpoint },
      { name = "PGUSER", value = "sca_${replace(var.cliente, "-", "_")}_backup" },
      { name = "PGDATABASE", value = "sca_${replace(var.cliente, "-", "_")}" },
      { name = "PGSSLMODE", value = "require" },
      { name = "BACKUP_AGE_RECIPIENTS", value = var.age_destinatarios },
      { name = "BACKUP_INTERVAL_MINUTES", value = "60" },
      { name = "BACKUP_KEEP_DAYS", value = "2" },
      { name = "BACKUP_RESTORE_EVERY_DAYS", value = "30" },
      { name = "BACKUP_PG_DUMP_ROW_SECURITY", value = tostring(var.respaldo_sin_bypassrls) },
      { name = "BACKUP_S3_BUCKET", value = var.bucket_respaldos },
      { name = "BACKUP_S3_REGION", value = var.region },
      { name = "BACKUP_S3_PREFIX", value = "sca/${var.entorno}/${var.cliente}/" },
      { name = "BACKUP_S3_LOCK_MODE", value = "COMPLIANCE" },
      { name = "BACKUP_S3_RETENTION_DAYS", value = "35" },
    ]
    secrets = [
      { name = "PGPASSWORD", valueFrom = "${aws_secretsmanager_secret.respaldo.arn}:PGPASSWORD::" },
      { name = "BACKUP_RESTORE_IDENTITY", valueFrom = "${aws_secretsmanager_secret.respaldo.arn}:BACKUP_RESTORE_IDENTITY::" },
    ]
    logConfiguration = local.logs
  }])
}

# ---------------------------------------------------------------- balanceo y servicio
resource "aws_lb_target_group" "app" {
  name                 = substr("${local.nombre}-app", 0, 32)
  port                 = 3000
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = var.vpc_id
  deregistration_delay = 30
  health_check {
    path                = "/api/health"
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
  stickiness {
    type    = "lb_cookie"
    enabled = false
  }
}

# Solo pasa si: host del cliente + encabezado secreto de Cloudflare + GET/HEAD/POST (SEC-031)
resource "aws_lb_listener_rule" "app" {
  listener_arn = var.listener_arn
  priority     = var.prioridad
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app.arn
  }
  condition {
    host_header { values = [var.hostname] }
  }
  condition {
    http_header {
      http_header_name = "X-Origen-SCA"
      values           = [var.secreto_origen]
    }
  }
  condition {
    http_request_method { values = ["GET", "HEAD", "POST"] }
  }
}

resource "aws_ecs_service" "app" {
  name                               = "${var.cliente}-app"
  cluster                            = var.cluster_arn
  task_definition                    = aws_ecs_task_definition.app.arn
  desired_count                      = var.tareas
  launch_type                        = "FARGATE"
  platform_version                   = "LATEST"
  deployment_minimum_healthy_percent = 100 # sin tiempo fuera: arranca las nuevas antes de quitar las viejas
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  enable_execute_command             = false
  propagate_tags                     = "SERVICE"
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.subredes_app
    security_groups  = [aws_security_group.tareas.id, var.sg_acceso_bd]
    assign_public_ip = var.ip_publica
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.app.arn
    container_name   = "app"
    container_port   = 3000
  }
  # El pipeline (infra/scripts/desplegar.sh) registra revisiones nuevas con la imagen firmada
  lifecycle { ignore_changes = [task_definition, desired_count] }
  depends_on = [aws_lb_listener_rule.app]
}

resource "aws_ecs_service" "respaldo" {
  name                               = "${var.cliente}-respaldo"
  cluster                            = var.cluster_arn
  task_definition                    = aws_ecs_task_definition.respaldo.arn
  desired_count                      = 1
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  enable_execute_command             = false
  network_configuration {
    subnets          = var.subredes_app
    security_groups  = [aws_security_group.tareas.id, var.sg_acceso_bd]
    assign_public_ip = var.ip_publica
  }
  lifecycle { ignore_changes = [task_definition] }
}

# Autoescalado por CPU (picos de cambio de turno)
resource "aws_appautoscaling_target" "app" {
  service_namespace  = "ecs"
  resource_id        = "service/${element(split("/", var.cluster_arn), 1)}/${aws_ecs_service.app.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.tareas
  max_capacity       = var.tareas_max
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${local.nombre}-cpu"
  service_namespace  = aws_appautoscaling_target.app.service_namespace
  resource_id        = aws_appautoscaling_target.app.resource_id
  scalable_dimension = aws_appautoscaling_target.app.scalable_dimension
  policy_type        = "TargetTrackingScaling"
  target_tracking_scaling_policy_configuration {
    target_value       = 60
    scale_in_cooldown  = 300
    scale_out_cooldown = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
