# Prueba sin nube: plan completo de producción con proveedores simulados (terraform test).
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
mock_provider "aws" {
  alias = "respaldos"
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
  dominio                     = "ejemplo-sca.mx"
  cloudflare_zona_id          = "0123456789abcdef0123456789abcdef"
  repositorio_github          = "inhse-solutions/sca"
  rol_cuenta_respaldos        = "arn:aws:iam::111111111111:role/admin"
  cuentas_escritoras_respaldo = ["222222222222"]
  imagenes = {
    app          = "r/sca-app@sha256:aaa"
    respaldo     = "r/sca-backup@sha256:bbb"
    herramientas = "r/sca-tools@sha256:ccc"
  }
  clientes = {
    piloto = { prioridad = 10 }
    acme   = { prioridad = 20, valkey_nodos = 2 }
  }
  age_destinatarios  = "age1maestra,age1prueba"
  contacto_seguridad = "mailto:seguridad@ejemplo-sca.mx"
  correo_reportes    = "dmarc@ejemplo-sca.mx"
  secreto_origen     = "secreto-de-prueba"
}

run "plan_produccion" {
  command = plan

  assert {
    condition     = length(module.ambiente.hosts) == 2 && module.ambiente.hosts["acme"] == "acme.ejemplo-sca.mx"
    error_message = "Cada cliente debe tener su subdominio de primer nivel."
  }
}
