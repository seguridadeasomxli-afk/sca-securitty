# Ambiente de STAGING (cuenta AWS de staging; mismos módulos que producción). Uso: infra/terraform/README.md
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
    key          = "staging/terraform.tfstate"
    region       = "mx-central-1"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Proyecto = "SCA", Ambiente = "staging", Gestion = "terraform", Responsable = "In-hse Solutions" }
  }
}

# Token con permisos solo de DNS, zona y WAF de esta zona: CLOUDFLARE_API_TOKEN (gestor de secretos)
provider "cloudflare" {}

module "ambiente" {
  source               = "../../modules/ambiente"
  nombre               = "sca-stg"
  entorno              = "staging"
  region               = var.region
  cidr                 = "10.50.0.0/16"
  nat                  = false # tareas en subred pública con IP propia y SG cerrado: ahorra el NAT
  dominio              = var.dominio
  cloudflare_zona_id   = var.cloudflare_zona_id
  repositorio_github   = var.repositorio_github
  imagenes             = var.imagenes
  rds_clase            = var.rds_clase
  rds_multi_az         = false
  rds_gb               = var.rds_gb
  rds_retencion_dias   = 3
  proteccion_borrado   = false
  clientes             = var.clientes
  bucket_respaldos     = var.bucket_respaldos
  bucket_respaldos_arn = "arn:aws:s3:::${var.bucket_respaldos}"
  kms_respaldos_arn    = var.kms_respaldos_arn
  age_destinatarios    = var.age_destinatarios
  contacto_seguridad   = var.contacto_seguridad
  secreto_origen       = var.secreto_origen
}

output "ambiente" { value = module.ambiente }
