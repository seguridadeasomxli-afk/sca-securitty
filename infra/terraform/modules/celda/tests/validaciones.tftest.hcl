# Reglas de entrada del módulo de celda (sin nube)
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_data "aws_caller_identity" {
    defaults = { account_id = "222222222222" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::222222222222:role/simulado" }
  }
  mock_resource "aws_kms_key" {
    defaults = { arn = "arn:aws:kms:mx-central-1:222222222222:key/simulada" }
  }
  mock_resource "aws_secretsmanager_secret" {
    defaults = { arn = "arn:aws:secretsmanager:mx-central-1:222222222222:secret:simulado" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::simulado" }
  }
  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:mx-central-1:222222222222:targetgroup/simulado/1" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:mx-central-1:222222222222:task-definition/simulado:1" }
  }
}
mock_provider "random" {
  mock_resource "random_password" {
    defaults = { result = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8" }
  }
}

variables {
  cliente              = "acme"
  entorno              = "produccion"
  prefijo              = "sca-prod"
  hostname             = "acme.ejemplo-sca.mx"
  prioridad            = 10
  vpc_id               = "vpc-1"
  subredes_app         = ["subnet-a", "subnet-b"]
  subredes_datos       = ["subnet-c", "subnet-d"]
  cluster_arn          = "arn:aws:ecs:mx-central-1:222222222222:cluster/sca-prod"
  listener_arn         = "arn:aws:elasticloadbalancing:mx-central-1:222222222222:listener/app/x/y/z"
  alb_sg_id            = "sg-alb"
  sg_acceso_bd         = "sg-bd"
  log_group            = "/sca/sca-prod/app"
  ecr_arns             = ["arn:aws:ecr:mx-central-1:222222222222:repository/sca-prod/sca-app"]
  secreto_origen       = "x"
  imagen_app           = "r/sca-app@sha256:a"
  imagen_respaldo      = "r/sca-backup@sha256:b"
  imagen_herramientas  = "r/sca-tools@sha256:c"
  bucket_respaldos     = "boveda"
  bucket_respaldos_arn = "arn:aws:s3:::boveda"
  kms_respaldos_arn    = "arn:aws:kms:mx-central-1:444444444444:key/k"
  age_destinatarios    = "age1a,age1b"
  smtp_host            = "email-smtp.mx-central-1.amazonaws.com"
  smtp_from            = "SCA <no-responder@notificaciones.ejemplo-sca.mx>"
  contacto_seguridad   = "mailto:seguridad@ejemplo-sca.mx"
  region               = "mx-central-1"
  rds_endpoint         = "bd.interna"
}

run "valida" {
  command = apply # con proveedores simulados: no toca la nube
  assert {
    condition     = aws_lb_listener_rule.app.condition != null && output.base_de_datos == "sca_acme"
    error_message = "Base de datos por cliente sca_<cliente>."
  }
  assert {
    condition     = aws_elasticache_replication_group.this.transit_encryption_enabled && aws_elasticache_replication_group.this.at_rest_encryption_enabled
    error_message = "Valkey debe cifrar en tránsito y en reposo."
  }
  assert {
    condition     = !strcontains(aws_ecs_task_definition.app.container_definitions, "MIGRATE_DATABASE_URL")
    error_message = "La app nunca recibe la credencial del dueño del esquema."
  }
}

run "nombre_reservado" {
  command = plan
  variables {
    cliente = "staging"
  }
  expect_failures = [var.cliente]
}
