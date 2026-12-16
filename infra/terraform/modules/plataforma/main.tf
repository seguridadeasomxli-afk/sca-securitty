# Plataforma compartida de un ambiente: llave KMS, clúster ECS, balanceador (ALB) detrás de
# Cloudflare, PostgreSQL administrado (RDS) y grupo de bitácoras. Cada cliente es una "celda"
# (modules/celda) con su base de datos, Valkey, bucket, secretos y servicio ECS propios.
terraform {
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
}

data "aws_caller_identity" "actual" {}
data "aws_region" "actual" {}

# ---------------------------------------------------------------- llave del ambiente
resource "aws_kms_key" "plataforma" {
  description             = "SCA ${var.nombre}: RDS, bitácoras y secretos de la plataforma"
  enable_key_rotation     = true
  deletion_window_in_days = 30
  policy                  = data.aws_iam_policy_document.kms.json
}

resource "aws_kms_alias" "plataforma" {
  name          = "alias/${var.nombre}"
  target_key_id = aws_kms_key.plataforma.key_id
}

data "aws_iam_policy_document" "kms" {
  statement {
    sid       = "Cuenta"
    actions   = ["kms:*"]
    resources = ["*"]
    principals {
      type        = "AWS"
      identifiers = ["arn:aws:iam::${data.aws_caller_identity.actual.account_id}:root"]
    }
  }
  statement {
    sid       = "CloudWatchLogs"
    actions   = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
    resources = ["*"]
    principals {
      type        = "Service"
      identifiers = ["logs.${data.aws_region.actual.region}.amazonaws.com"]
    }
    condition {
      test     = "ArnLike"
      variable = "kms:EncryptionContext:aws:logs:arn"
      values   = ["arn:aws:logs:${data.aws_region.actual.region}:${data.aws_caller_identity.actual.account_id}:*"]
    }
  }
}

# ---------------------------------------------------------------- bitácoras
resource "aws_cloudwatch_log_group" "app" {
  name              = "/sca/${var.nombre}/app"
  retention_in_days = var.retencion_logs_dias
  kms_key_id        = aws_kms_key.plataforma.arn
}

# ---------------------------------------------------------------- ECS
resource "aws_ecs_cluster" "this" {
  name = var.nombre
  setting {
    name  = "containerInsights"
    value = var.container_insights ? "enabled" : "disabled"
  }
}

resource "aws_ecs_cluster_capacity_providers" "this" {
  cluster_name       = aws_ecs_cluster.this.name
  capacity_providers = ["FARGATE"]
  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
  }
}

# ---------------------------------------------------------------- grupos de seguridad
resource "aws_security_group" "alb" {
  name        = "${var.nombre}-alb"
  description = "ALB: solo HTTPS desde los rangos de Cloudflare"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "alb_cf_v4" {
  for_each          = toset(var.cloudflare_ipv4)
  security_group_id = aws_security_group.alb.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "Cloudflare"
}

resource "aws_vpc_security_group_ingress_rule" "alb_cf_v6" {
  for_each          = toset(var.cloudflare_ipv6)
  security_group_id = aws_security_group.alb.id
  cidr_ipv6         = each.value
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  description       = "Cloudflare"
}

resource "aws_vpc_security_group_egress_rule" "alb_tareas" {
  security_group_id = aws_security_group.alb.id
  cidr_ipv4         = var.cidr_vpc
  ip_protocol       = "tcp"
  from_port         = 3000
  to_port           = 3000
  description       = "Hacia las tareas de la app"
}

# Las tareas que deben llegar a PostgreSQL llevan este grupo además del de su celda.
resource "aws_security_group" "acceso_bd" {
  name        = "${var.nombre}-acceso-bd"
  description = "Marca de las tareas autorizadas a conectarse a RDS"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_egress_rule" "acceso_bd" {
  security_group_id            = aws_security_group.acceso_bd.id
  referenced_security_group_id = aws_security_group.rds.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_security_group" "rds" {
  name        = "${var.nombre}-rds"
  description = "PostgreSQL: solo desde tareas autorizadas"
  vpc_id      = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "rds" {
  security_group_id            = aws_security_group.rds.id
  referenced_security_group_id = aws_security_group.acceso_bd.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

# ---------------------------------------------------------------- balanceador
resource "aws_s3_bucket" "logs_alb" {
  bucket        = "${var.nombre}-alb-logs-${data.aws_caller_identity.actual.account_id}"
  force_destroy = false
}

resource "aws_s3_bucket_public_access_block" "logs_alb" {
  bucket                  = aws_s3_bucket.logs_alb.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "logs_alb" {
  bucket = aws_s3_bucket.logs_alb.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" } # el ALB no admite SSE-KMS
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "logs_alb" {
  bucket = aws_s3_bucket.logs_alb.id
  rule {
    id     = "retencion"
    status = "Enabled"
    filter {}
    expiration { days = var.retencion_logs_dias }
  }
}

data "aws_iam_policy_document" "logs_alb" {
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.logs_alb.arn}/alb/AWSLogs/${data.aws_caller_identity.actual.account_id}/*"]
    principals {
      type        = "Service"
      identifiers = ["logdelivery.elasticloadbalancing.amazonaws.com"]
    }
  }
  statement {
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.logs_alb.arn, "${aws_s3_bucket.logs_alb.arn}/*"]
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

resource "aws_s3_bucket_policy" "logs_alb" {
  bucket = aws_s3_bucket.logs_alb.id
  policy = data.aws_iam_policy_document.logs_alb.json
}

resource "aws_lb" "this" {
  name                       = var.nombre
  load_balancer_type         = "application"
  internal                   = false
  security_groups            = [aws_security_group.alb.id]
  subnets                    = var.subredes_publicas
  drop_invalid_header_fields = true
  enable_deletion_protection = var.proteccion_borrado
  idle_timeout               = 120 # SSE manda ping cada 20 s (src/app/api/live/route.ts)
  ip_address_type            = "ipv4"
  access_logs {
    bucket  = aws_s3_bucket.logs_alb.id
    prefix  = "alb"
    enabled = true
  }
  depends_on = [aws_s3_bucket_policy.logs_alb]
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.this.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-2021-06"
  certificate_arn   = var.certificado_arn
  # Cada celda agrega su regla (host + encabezado secreto de Cloudflare + GET/HEAD/POST).
  # Lo que no coincide (IP directa, otro método, sin encabezado) recibe 403.
  default_action {
    type = "fixed-response"
    fixed_response {
      content_type = "text/plain"
      message_body = "Acceso denegado"
      status_code  = "403"
    }
  }
}

# ---------------------------------------------------------------- PostgreSQL (RDS)
resource "aws_db_subnet_group" "this" {
  name       = var.nombre
  subnet_ids = var.subredes_datos
}

resource "aws_db_parameter_group" "pg16" {
  name   = "${var.nombre}-pg16"
  family = "postgres16"

  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "password_encryption"
    value = "scram-sha-256"
  }
  parameter {
    name         = "shared_preload_libraries"
    value        = "pg_stat_statements,pgaudit"
    apply_method = "pending-reboot"
  }
  parameter {
    name  = "pgaudit.log"
    value = "ddl,role"
  }
  parameter {
    name  = "pgaudit.role"
    value = "rds_pgaudit"
  }
  parameter {
    name  = "log_connections"
    value = "1"
  }
  parameter {
    name  = "log_disconnections"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "2000"
  }
  parameter {
    name  = "idle_in_transaction_session_timeout"
    value = "300000"
  }
}

resource "aws_db_instance" "this" {
  identifier                          = var.nombre
  engine                              = "postgres"
  engine_version                      = var.rds_version
  instance_class                      = var.rds_clase
  multi_az                            = var.rds_multi_az
  allocated_storage                   = var.rds_gb
  max_allocated_storage               = var.rds_gb_max
  storage_type                        = "gp3"
  storage_encrypted                   = true
  kms_key_id                          = aws_kms_key.plataforma.arn
  db_subnet_group_name                = aws_db_subnet_group.this.name
  vpc_security_group_ids              = [aws_security_group.rds.id]
  parameter_group_name                = aws_db_parameter_group.pg16.name
  publicly_accessible                 = false
  username                            = "sca_admin"
  manage_master_user_password         = true # contraseña en Secrets Manager, rotada por AWS
  master_user_secret_kms_key_id       = aws_kms_key.plataforma.arn
  iam_database_authentication_enabled = false
  backup_retention_period             = var.rds_retencion_dias # PITR
  backup_window                       = "08:00-08:30"          # 02:00 hora del centro de México
  maintenance_window                  = "sun:09:00-sun:10:00"
  copy_tags_to_snapshot               = true
  deletion_protection                 = var.proteccion_borrado
  skip_final_snapshot                 = !var.proteccion_borrado
  final_snapshot_identifier           = var.proteccion_borrado ? "${var.nombre}-final" : null
  auto_minor_version_upgrade          = true
  enabled_cloudwatch_logs_exports     = ["postgresql"]
  ca_cert_identifier                  = "rds-ca-rsa2048-g1"
  apply_immediately                   = false
}

# ---------------------------------------------------------------- registro privado (ECR)
# CI publica y firma en GHCR; el despliegue verifica la firma y copia el MISMO digest aquí.
resource "aws_ecr_repository" "imagenes" {
  for_each             = toset(["sca-app", "sca-backup", "sca-tools"])
  name                 = "${var.nombre}/${each.value}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration {
    encryption_type = "KMS"
    kms_key         = aws_kms_key.plataforma.arn
  }
}

resource "aws_ecr_lifecycle_policy" "imagenes" {
  for_each   = aws_ecr_repository.imagenes
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Conservar las 30 imágenes más recientes (reversión)"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}
