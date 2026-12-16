variable "nombre" {
  description = "Prefijo del ambiente, p. ej. sca-prod"
  type        = string
}
variable "vpc_id" { type = string }
variable "cidr_vpc" { type = string }
variable "subredes_publicas" { type = list(string) }
variable "subredes_datos" { type = list(string) }
variable "certificado_arn" {
  description = "Certificado ACM del dominio de clientes (comodín *.dominio)"
  type        = string
}
variable "cloudflare_ipv4" {
  description = "Rangos IPv4 de Cloudflare (https://www.cloudflare.com/ips-v4)"
  type        = list(string)
}
variable "cloudflare_ipv6" {
  type    = list(string)
  default = []
}
variable "rds_clase" {
  type    = string
  default = "db.t4g.medium"
}
variable "rds_version" {
  type    = string
  default = "16"
}
variable "rds_multi_az" {
  type    = bool
  default = true
}
variable "rds_gb" {
  type    = number
  default = 50
}
variable "rds_gb_max" {
  type    = number
  default = 500
}
variable "rds_retencion_dias" {
  description = "Días de respaldo automático y recuperación a un punto en el tiempo (PITR)"
  type        = number
  default     = 14
}
variable "retencion_logs_dias" {
  type    = number
  default = 365
}
variable "container_insights" {
  type    = bool
  default = false
}
variable "proteccion_borrado" {
  type    = bool
  default = true
}
