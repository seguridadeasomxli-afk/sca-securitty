variable "cliente" {
  description = "Identificador corto del cliente (minúsculas, sin espacios), p. ej. acme"
  type        = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,20}$", var.cliente)) && !contains(["www", "app", "api", "staging", "status", "files", "mail", "correo"], var.cliente)
    error_message = "Usa 2-21 caracteres a-z, 0-9 o guion; no uses nombres reservados del dominio."
  }
}
variable "entorno" {
  description = "staging o produccion"
  type        = string
}
variable "prefijo" {
  description = "Prefijo del ambiente (igual al de la plataforma), p. ej. sca-prod"
  type        = string
}
variable "hostname" {
  description = "Nombre completo del cliente, p. ej. acme.scasystem.mx"
  type        = string
}
variable "prioridad" {
  description = "Prioridad única de la regla del ALB (1-50000)"
  type        = number
}

# Plataforma
variable "vpc_id" { type = string }
variable "subredes_app" { type = list(string) }
variable "subredes_datos" { type = list(string) }
variable "ip_publica" {
  description = "Tareas con IP pública (solo staging sin NAT)"
  type        = bool
  default     = false
}
variable "cluster_arn" { type = string }
variable "listener_arn" { type = string }
variable "alb_sg_id" { type = string }
variable "sg_acceso_bd" { type = string }
variable "log_group" { type = string }
variable "ecr_arns" { type = list(string) }
variable "secreto_origen" {
  description = "Valor del encabezado X-Origen-SCA que Cloudflare agrega (Transform Rule). Pasar por TF_VAR, nunca en archivos."
  type        = string
  sensitive   = true
}

# Imágenes (digest completo: repo@sha256:...). El pipeline las actualiza fuera de Terraform.
variable "imagen_app" { type = string }
variable "imagen_respaldo" { type = string }
variable "imagen_herramientas" { type = string }

# Tamaño
variable "tareas" {
  type    = number
  default = 2
}
variable "tareas_max" {
  type    = number
  default = 4
}
variable "cpu" {
  type    = number
  default = 512
}
variable "memoria" {
  type    = number
  default = 1024
}
variable "valkey_nodo" {
  type    = string
  default = "cache.t4g.micro"
}
variable "valkey_nodos" {
  description = "1 = sin réplica; 2 = réplica en otra zona con conmutación automática"
  type        = number
  default     = 1
}

# Respaldos
variable "bucket_respaldos" { type = string }
variable "bucket_respaldos_arn" { type = string }
variable "kms_respaldos_arn" { type = string }
variable "age_destinatarios" {
  description = "Llaves PÚBLICAS age (maestra fuera de línea + de prueba), separadas por coma"
  type        = string
}
variable "respaldo_sin_bypassrls" {
  description = "true si el rol sca_backup se creó sin BYPASSRLS (RDS): pg_dump --enable-row-security"
  type        = bool
  default     = true
}

# Correo y contacto
variable "smtp_host" { type = string }
variable "smtp_from" { type = string }
variable "contacto_seguridad" { type = string }
variable "region" { type = string }
variable "retencion_versiones_dias" {
  description = "Días que se guardan versiones anteriores/borradas de evidencias (recuperación)"
  type        = number
  default     = 30
}
variable "rds_endpoint" { type = string }
