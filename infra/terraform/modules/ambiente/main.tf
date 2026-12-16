# Un ambiente completo (staging o producción) en su propia cuenta AWS: red, plataforma,
# celdas de clientes, certificado, correo transaccional (SES), DNS y rol de despliegue (OIDC).
terraform {
  required_providers {
    aws        = { source = "hashicorp/aws", version = "~> 6.0" }
    cloudflare = { source = "cloudflare/cloudflare", version = "~> 5.9" }
    random     = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

data "aws_caller_identity" "actual" {}
data "cloudflare_ip_ranges" "cf" {}

locals {
  sufijo = var.entorno == "produccion" ? "" : "-staging"
  correo = "notificaciones${local.sufijo}.${var.dominio}"
  hosts  = { for c, _ in var.clientes : c => "${c}${local.sufijo}.${var.dominio}" }
  cuenta = data.aws_caller_identity.actual.account_id
}

# Llave de bitácoras de la red (antes de la plataforma para no crear ciclos)
resource "aws_kms_key" "red" {
  description         = "SCA ${var.nombre}: flow logs"
  enable_key_rotation = true
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "Cuenta", Effect = "Allow", Principal = { AWS = "arn:aws:iam::${local.cuenta}:root" }, Action = "kms:*", Resource = "*" },
      {
        Sid       = "Logs", Effect = "Allow", Principal = { Service = "logs.${var.region}.amazonaws.com" },
        Action    = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"], Resource = "*",
        Condition = { ArnLike = { "kms:EncryptionContext:aws:logs:arn" = "arn:aws:logs:${var.region}:${local.cuenta}:*" } }
      },
    ]
  })
}

module "red" {
  source   = "../red"
  nombre   = var.nombre
  cidr     = var.cidr
  zonas    = var.zonas
  nat      = var.nat
  kms_logs = aws_kms_key.red.arn
}

# ---------------------------------------------------------------- certificado de origen (ACM)
# Solo el comodín: el ALB atiende <cliente>.dominio; el dominio raíz y www son el sitio comercial.
resource "aws_acm_certificate" "comodin" {
  domain_name       = "*.${var.dominio}"
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "cloudflare_dns_record" "acm" {
  zone_id = var.cloudflare_zona_id
  name    = trimsuffix(one(aws_acm_certificate.comodin.domain_validation_options).resource_record_name, ".")
  type    = one(aws_acm_certificate.comodin.domain_validation_options).resource_record_type
  content = trimsuffix(one(aws_acm_certificate.comodin.domain_validation_options).resource_record_value, ".")
  ttl     = 300
  proxied = false
  comment = "Validación ACM ${var.entorno}"
}

resource "aws_acm_certificate_validation" "comodin" {
  certificate_arn         = aws_acm_certificate.comodin.arn
  validation_record_fqdns = [cloudflare_dns_record.acm.name]
}

module "plataforma" {
  source             = "../plataforma"
  nombre             = var.nombre
  vpc_id             = module.red.vpc_id
  cidr_vpc           = module.red.cidr
  subredes_publicas  = module.red.subredes_publicas
  subredes_datos     = module.red.subredes_datos
  certificado_arn    = aws_acm_certificate_validation.comodin.certificate_arn
  cloudflare_ipv4    = data.cloudflare_ip_ranges.cf.ipv4_cidrs
  cloudflare_ipv6    = data.cloudflare_ip_ranges.cf.ipv6_cidrs
  rds_clase          = var.rds_clase
  rds_multi_az       = var.rds_multi_az
  rds_gb             = var.rds_gb
  rds_retencion_dias = var.rds_retencion_dias
  proteccion_borrado = var.proteccion_borrado
}

# ---------------------------------------------------------------- correo transaccional (SES)
resource "aws_sesv2_email_identity" "correo" {
  email_identity = local.correo
  dkim_signing_attributes { next_signing_key_length = "RSA_2048_BIT" }
}

resource "cloudflare_dns_record" "dkim" {
  count   = 3
  zone_id = var.cloudflare_zona_id
  name    = "${aws_sesv2_email_identity.correo.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${local.correo}"
  type    = "CNAME"
  content = "${aws_sesv2_email_identity.correo.dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"
  ttl     = 3600
  proxied = false
  comment = "DKIM SES ${var.entorno}"
}

resource "aws_sesv2_email_identity_mail_from_attributes" "correo" {
  email_identity         = aws_sesv2_email_identity.correo.email_identity
  mail_from_domain       = "rebotes.${local.correo}"
  behavior_on_mx_failure = "REJECT_MESSAGE"
}

resource "cloudflare_dns_record" "mail_from_mx" {
  zone_id  = var.cloudflare_zona_id
  name     = "rebotes.${local.correo}"
  type     = "MX"
  content  = "feedback-smtp.${var.region}.amazonses.com"
  priority = 10
  ttl      = 3600
}

resource "cloudflare_dns_record" "mail_from_spf" {
  zone_id = var.cloudflare_zona_id
  name    = "rebotes.${local.correo}"
  type    = "TXT"
  content = "\"v=spf1 include:amazonses.com -all\""
  ttl     = 3600
}

resource "cloudflare_dns_record" "correo_spf" {
  zone_id = var.cloudflare_zona_id
  name    = local.correo
  type    = "TXT"
  content = "\"v=spf1 include:amazonses.com -all\""
  ttl     = 3600
}

# Usuario SMTP solo para enviar desde la identidad; la llave la crea scripts/rotate-secrets.sh ses
resource "aws_iam_user" "smtp" {
  name = "${var.nombre}-ses-smtp"
}

resource "aws_iam_user_policy" "smtp" {
  user = aws_iam_user.smtp.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ses:SendRawEmail"]
      Resource = aws_sesv2_email_identity.correo.arn
    }]
  })
}

# ---------------------------------------------------------------- celdas de clientes
module "celda" {
  source   = "../celda"
  for_each = var.clientes

  cliente   = each.key
  entorno   = var.entorno
  prefijo   = var.nombre
  hostname  = local.hosts[each.key]
  prioridad = each.value.prioridad
  region    = var.region

  vpc_id         = module.red.vpc_id
  subredes_app   = var.nat ? module.red.subredes_privadas : module.red.subredes_publicas
  ip_publica     = !var.nat
  subredes_datos = module.red.subredes_datos
  cluster_arn    = module.plataforma.cluster_arn
  listener_arn   = module.plataforma.listener_arn
  alb_sg_id      = module.plataforma.alb_sg_id
  sg_acceso_bd   = module.plataforma.sg_acceso_bd
  log_group      = module.plataforma.log_group
  ecr_arns       = module.plataforma.ecr_arns
  rds_endpoint   = module.plataforma.rds_endpoint
  secreto_origen = var.secreto_origen

  imagen_app          = var.imagenes.app
  imagen_respaldo     = var.imagenes.respaldo
  imagen_herramientas = var.imagenes.herramientas

  tareas       = each.value.tareas
  tareas_max   = each.value.tareas_max
  cpu          = each.value.cpu
  memoria      = each.value.memoria
  valkey_nodos = each.value.valkey_nodos

  bucket_respaldos     = var.bucket_respaldos
  bucket_respaldos_arn = var.bucket_respaldos_arn
  kms_respaldos_arn    = var.kms_respaldos_arn
  age_destinatarios    = var.age_destinatarios

  smtp_host          = "email-smtp.${var.region}.amazonaws.com"
  smtp_from          = "SCA System <no-responder@${local.correo}>"
  contacto_seguridad = var.contacto_seguridad
}

resource "cloudflare_dns_record" "cliente" {
  for_each = local.hosts
  zone_id  = var.cloudflare_zona_id
  name     = each.value
  type     = "CNAME"
  content  = module.plataforma.alb_dns
  ttl      = 1 # automático (proxied)
  proxied  = true
  comment  = "SCA ${var.entorno} · ${each.key}"
}

# ---------------------------------------------------------------- despliegue desde GitHub (OIDC)
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "despliegue" {
  name = "${var.nombre}-despliegue-github"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          # Solo jobs del ambiente de GitHub con el mismo nombre (produccion exige aprobación)
          "token.actions.githubusercontent.com:sub" = "repo:${var.repositorio_github}:environment:${var.entorno}"
        }
      }
    }]
  })
}

resource "aws_iam_role_policy" "despliegue" {
  role = aws_iam_role.despliegue.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Sid = "TokenECR", Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      {
        Sid      = "PublicarECR", Effect = "Allow",
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload", "ecr:DescribeImages", "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart"],
        Resource = module.plataforma.ecr_arns
      },
      {
        Sid      = "ECS", Effect = "Allow",
        Action   = ["ecs:DescribeServices", "ecs:DescribeTaskDefinition", "ecs:DescribeTasks", "ecs:ListTasks", "ecs:RegisterTaskDefinition", "ecs:RunTask", "ecs:UpdateService", "ecs:TagResource"],
        Resource = "*"
      },
      {
        Sid      = "PasarRoles", Effect = "Allow", Action = ["iam:PassRole"],
        Resource = "arn:aws:iam::${local.cuenta}:role/${var.nombre}-*"
      },
      {
        Sid      = "VersionesDesplegadas", Effect = "Allow", Action = ["ssm:GetParameter", "ssm:PutParameter"],
        Resource = "arn:aws:ssm:${var.region}:${local.cuenta}:parameter/sca/${var.entorno}/*"
      },
      {
        Sid      = "SalidaMigraciones", Effect = "Allow", Action = ["logs:GetLogEvents", "logs:FilterLogEvents"],
        Resource = "${module.plataforma.log_group_arn}:*"
      },
    ]
  })
}

# ---------------------------------------------------------------- configuración para el despliegue
# infra/scripts/desplegar.sh la lee (el pipeline no necesita acceso al estado de Terraform).
resource "aws_ssm_parameter" "config" {
  name = "/sca/${var.entorno}/config"
  type = "String"
  value = jsonencode({
    cluster      = module.plataforma.cluster_nombre
    subredes     = var.nat ? module.red.subredes_privadas : module.red.subredes_publicas
    ip_publica   = !var.nat
    sg_acceso_bd = module.plataforma.sg_acceso_bd
    ecr          = module.plataforma.ecr
    log_group    = module.plataforma.log_group
    clientes = { for c, m in module.celda : c => {
      host              = local.hosts[c]
      sg                = m.sg_tareas
      servicio_app      = m.servicio_app
      servicio_respaldo = m.servicio_respaldo
      familias          = m.familias
    } }
  })
}
