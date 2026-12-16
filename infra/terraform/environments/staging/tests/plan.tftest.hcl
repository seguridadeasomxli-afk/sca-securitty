# Prueba sin nube: plan completo de staging con proveedores simulados (terraform test).
# Verifica que los módulos encajan y algunas reglas de seguridad del diseño.
mock_provider "aws" {
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_data "aws_caller_identity" {
    defaults = { account_id = "222222222222" }
  }
  mock_data "aws_region" {
    defaults = { region = "mx-central-1" }
  }
}
mock_provider "cloudflare" {}
mock_provider "random" {}

variables {
  dominio            = "ejemplo-sca.mx"
  cloudflare_zona_id = "0123456789abcdef0123456789abcdef"
  repositorio_github = "inhse-solutions/sca"
  bucket_respaldos   = "sca-respaldos-444444444444"
  kms_respaldos_arn  = "arn:aws:kms:mx-central-1:444444444444:key/x"
  imagenes = {
    app          = "r/sca-app@sha256:aaa"
    respaldo     = "r/sca-backup@sha256:bbb"
    herramientas = "r/sca-tools@sha256:ccc"
  }
  clientes = {
    demo = { prioridad = 10, tareas = 1 }
  }
  age_destinatarios  = "age1maestra,age1prueba"
  contacto_seguridad = "mailto:seguridad@ejemplo-sca.mx"
  secreto_origen     = "secreto-de-prueba"
}

run "plan_staging" {
  command = plan

  assert {
    condition     = module.ambiente.hosts["demo"] == "demo-staging.ejemplo-sca.mx" && module.ambiente.ip_publica
    error_message = "Staging usa <cliente>-staging.dominio y tareas con IP pública (sin NAT)."
  }
}
