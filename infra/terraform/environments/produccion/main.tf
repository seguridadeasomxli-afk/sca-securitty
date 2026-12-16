# Ambiente de PRODUCCIÓN (cuenta AWS de producción). Uso: infra/terraform/README.md
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws        = { source = "hashicorp/aws", version = "~> 6.0" }
    cloudflare = { source = "cloudflare/cloudflare", version = "~> 5.9" }
    random     = { source = "hashicorp/random", version = "~> 3.6" }
  }
  # Estado remoto cifrado (KMS) y con bloqueo nativo de S3. El bucket va en backend.hcl
  # (ver backend.hcl.example), creado con infra/terraform/bootstrap.
  backend "s3" {
    key          = "produccion/terraform.tfstate"
    region       = "mx-central-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Proyecto = "SCA", Ambiente = "produccion", Gestion = "terraform", Responsable = "In-hse Solutions" }
  }
}

# Cuenta de respaldos (bóveda inmutable): se entra asumiendo un rol administrado en esa cuenta
provider "aws" {
  alias  = "respaldos"
  region = var.region
  assume_role { role_arn = var.rol_cuenta_respaldos }
  default_tags {
    tags = { Proyecto = "SCA", Ambiente = "respaldos", Gestion = "terraform" }
  }
}

# Token con permisos solo de DNS, zona y WAF de esta zona: CLOUDFLARE_API_TOKEN (gestor de secretos)
provider "cloudflare" {}

module "respaldos" {
  source             = "../../modules/respaldos"
  providers          = { aws = aws.respaldos }
  nombre             = "sca"
  cuentas_escritoras = var.cuentas_escritoras_respaldo
}

module "zona" {
  source            = "../../modules/cloudflare-zona"
  zona_id           = var.cloudflare_zona_id
  dominio           = var.dominio
  secreto_origen    = var.secreto_origen
  correo_reportes   = var.correo_reportes
  dmarc_politica    = var.dmarc_politica
  paises_permitidos = var.paises_permitidos
}

module "ambiente" {
  source               = "../../modules/ambiente"
  nombre               = "sca-prod"
  entorno              = "produccion"
  region               = var.region
  cidr                 = "10.40.0.0/16"
  nat                  = true
  dominio              = var.dominio
  cloudflare_zona_id   = var.cloudflare_zona_id
  repositorio_github   = var.repositorio_github
  imagenes             = var.imagenes
  rds_clase            = var.rds_clase
  rds_multi_az         = true
  rds_gb               = var.rds_gb
  rds_retencion_dias   = 14
  proteccion_borrado   = true
  clientes             = var.clientes
  bucket_respaldos     = module.respaldos.bucket
  bucket_respaldos_arn = module.respaldos.bucket_arn
  kms_respaldos_arn    = module.respaldos.kms_arn
  age_destinatarios    = var.age_destinatarios
  contacto_seguridad   = var.contacto_seguridad
  secreto_origen       = var.secreto_origen
}

output "ambiente" { value = module.ambiente }
output "bucket_respaldos" { value = module.respaldos.bucket }
