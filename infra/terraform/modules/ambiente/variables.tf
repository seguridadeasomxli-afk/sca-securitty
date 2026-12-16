variable "nombre" {
  description = "Prefijo de recursos del ambiente, p. ej. sca-prod"
  type        = string
}
variable "entorno" {
  description = "staging o produccion"
  type        = string
  validation {
    condition     = contains(["staging", "produccion"], var.entorno)
    error_message = "entorno debe ser staging o produccion."
  }
}
variable "region" {
  type    = string
  default = "mx-central-1"
}
variable "zonas" {
  type    = list(string)
  default = ["mx-central-1a", "mx-central-1b"]
}
variable "cidr" { type = string }
variable "nat" {
  type    = bool
  default = true
}
variable "dominio" {
  description = "Dominio de la plataforma, p. ej. scasystem.mx"
  type        = string
}
variable "cloudflare_zona_id" { type = string }
variable "repositorio_github" {
  description = "organizacion/repositorio que puede desplegar (OIDC), p. ej. inhse-solutions/sca"
  type        = string
}
variable "imagenes" {
  description = "Digests iniciales (repo@sha256:...) de app, respaldo y herramientas"
  type = object({
    app          = string
    respaldo     = string
    herramientas = string
  })
}
variable "rds_clase" { type = string }
variable "rds_multi_az" { type = bool }
variable "rds_gb" {
  type    = number
  default = 50
}
variable "rds_retencion_dias" {
  type    = number
  default = 14
}
variable "proteccion_borrado" {
  type    = bool
  default = true
}
variable "clientes" {
  description = "Celdas: clave = identificador del cliente"
  type = map(object({
    prioridad    = number
    tareas       = optional(number, 2)
    tareas_max   = optional(number, 4)
    cpu          = optional(number, 512)
    memoria      = optional(number, 1024)
    valkey_nodos = optional(number, 1)
  }))
}
variable "bucket_respaldos" { type = string }
variable "bucket_respaldos_arn" { type = string }
variable "kms_respaldos_arn" { type = string }
variable "age_destinatarios" { type = string }
variable "contacto_seguridad" { type = string }
variable "secreto_origen" {
  type      = string
  sensitive = true
}
