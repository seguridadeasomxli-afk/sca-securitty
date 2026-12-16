variable "region" {
  type    = string
  default = "mx-central-1"
}
variable "dominio" { type = string }
variable "cloudflare_zona_id" { type = string }
variable "repositorio_github" { type = string }
variable "rol_cuenta_respaldos" {
  description = "ARN del rol de administración en la cuenta de respaldos"
  type        = string
}
variable "cuentas_escritoras_respaldo" {
  description = "IDs de las cuentas de producción y staging"
  type        = list(string)
}
variable "imagenes" {
  type = object({
    app          = string
    respaldo     = string
    herramientas = string
  })
}
variable "rds_clase" {
  description = "db.t4g.medium (1-2 clientes) · db.t4g.large (3-8) · db.m7g.xlarge (9-20); docs/despliegue/COSTOS.md"
  type        = string
  default     = "db.t4g.medium"
}
variable "rds_gb" {
  type    = number
  default = 50
}
variable "clientes" {
  type = map(object({
    prioridad    = number
    tareas       = optional(number, 2)
    tareas_max   = optional(number, 4)
    cpu          = optional(number, 512)
    memoria      = optional(number, 1024)
    valkey_nodos = optional(number, 1)
  }))
}
variable "age_destinatarios" { type = string }
variable "contacto_seguridad" { type = string }
variable "correo_reportes" { type = string }
variable "dmarc_politica" {
  type    = string
  default = "none"
}
variable "paises_permitidos" {
  type    = list(string)
  default = []
}
variable "secreto_origen" {
  description = "Pasar con TF_VAR_secreto_origen desde el gestor de secretos; nunca en archivos"
  type        = string
  sensitive   = true
}
