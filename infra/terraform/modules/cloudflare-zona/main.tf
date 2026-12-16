# Configuración de la ZONA en Cloudflare (una vez, compartida por staging y producción):
# DNSSEC, TLS estricto, CAA, DMARC/TLS-RPT, WAF administrado (Cloudflare + OWASP), bloqueo de
# métodos (SEC-031), límite de intentos en autenticación y encabezado secreto hacia el origen.
terraform {
  required_providers {
    cloudflare = { source = "cloudflare/cloudflare", version = "~> 5.9" }
  }
}

variable "zona_id" { type = string }
variable "dominio" { type = string }
variable "secreto_origen" {
  type      = string
  sensitive = true
}
variable "correo_reportes" {
  description = "Buzón que recibe reportes DMARC/TLS-RPT/CAA, p. ej. dmarc@scasystem.mx"
  type        = string
}
variable "dmarc_politica" {
  description = "none (primeras 2-4 semanas) → quarantine → reject"
  type        = string
  default     = "none"
  validation {
    condition     = contains(["none", "quarantine", "reject"], var.dmarc_politica)
    error_message = "dmarc_politica: none, quarantine o reject."
  }
}
variable "paises_permitidos" {
  description = "Si no está vacío, bloquea países fuera de la lista (p. ej. [\"MX\", \"US\"])"
  type        = list(string)
  default     = []
}

# ---------------------------------------------------------------- DNSSEC y TLS
resource "cloudflare_zone_dnssec" "this" {
  zone_id = var.zona_id
  status  = "active"
}

resource "cloudflare_zone_setting" "ajustes" {
  for_each = {
    ssl                      = "strict" # Cloudflare ↔ origen con certificado válido
    min_tls_version          = "1.2"
    tls_1_3                  = "on"
    always_use_https         = "on"
    automatic_https_rewrites = "on"
    http3                    = "on"
    opportunistic_encryption = "on"
  }
  zone_id    = var.zona_id
  setting_id = each.key
  value      = each.value
}

# ---------------------------------------------------------------- CAA (quién puede emitir certificados)
# Cloudflare agrega solo los CAA de sus propias autoridades (Universal SSL).
resource "cloudflare_dns_record" "caa" {
  for_each = {
    acm         = { tag = "issue", value = "amazon.com" }
    letsencrypt = { tag = "issue", value = "letsencrypt.org" }
    sinComodin  = { tag = "issuewild", value = "amazon.com" }
    reporte     = { tag = "iodef", value = "mailto:${var.correo_reportes}" }
  }
  zone_id = var.zona_id
  name    = var.dominio
  type    = "CAA"
  ttl     = 3600
  data = {
    flags = 0
    tag   = each.value.tag
    value = each.value.value
  }
}

# ---------------------------------------------------------------- correo: DMARC y TLS-RPT
resource "cloudflare_dns_record" "dmarc" {
  zone_id = var.zona_id
  name    = "_dmarc.${var.dominio}"
  type    = "TXT"
  ttl     = 3600
  content = "\"v=DMARC1; p=${var.dmarc_politica}; sp=${var.dmarc_politica}; adkim=s; aspf=s; pct=100; rua=mailto:${var.correo_reportes}; fo=1\""
}

resource "cloudflare_dns_record" "tls_rpt" {
  zone_id = var.zona_id
  name    = "_smtp._tls.${var.dominio}"
  type    = "TXT"
  ttl     = 3600
  content = "\"v=TLSRPTv1; rua=mailto:${var.correo_reportes}\""
}

# ---------------------------------------------------------------- WAF
resource "cloudflare_ruleset" "administradas" {
  zone_id = var.zona_id
  name    = "SCA reglas administradas"
  kind    = "zone"
  phase   = "http_request_firewall_managed"
  rules = [
    {
      description       = "Cloudflare Managed Ruleset"
      expression        = "true"
      action            = "execute"
      action_parameters = { id = "efb7b8c949ac4650a09736fc376e9aee" }
      enabled           = true
    },
    {
      description       = "OWASP Core Ruleset"
      expression        = "true"
      action            = "execute"
      action_parameters = { id = "4814384a9e5d4991b9815dcfc25d2f1f" }
      enabled           = true
    },
  ]
}

resource "cloudflare_ruleset" "propias" {
  zone_id = var.zona_id
  name    = "SCA reglas propias"
  kind    = "zone"
  phase   = "http_request_firewall_custom"
  rules = concat([
    {
      description = "SEC-031: solo GET, HEAD y POST"
      expression  = "not http.request.method in {\"GET\" \"HEAD\" \"POST\"}"
      action      = "block"
      enabled     = true
    },
    ], length(var.paises_permitidos) == 0 ? [] : [{
      description = "Solo países permitidos"
      expression  = "not ip.src.country in {${join(" ", [for p in var.paises_permitidos : "\"${p}\""])}}"
      action      = "block"
      enabled     = true
  }])
}

# Respaldo del límite que ya aplica la app (D-S21): frena fuerza bruta antes del origen
resource "cloudflare_ruleset" "limites" {
  zone_id = var.zona_id
  name    = "SCA límites"
  kind    = "zone"
  phase   = "http_ratelimit"
  rules = [{
    description = "Autenticación: 20 por minuto por IP"
    expression  = "(http.request.uri.path eq \"/login\" or starts_with(http.request.uri.path, \"/api/auth/\") or starts_with(http.request.uri.path, \"/recuperar\")) and http.request.method eq \"POST\""
    action      = "block"
    ratelimit = {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 60
      requests_per_period = 20
      mitigation_timeout  = 600
    }
    enabled = true
  }]
}

# El ALB solo acepta peticiones con este encabezado (modules/celda): nadie llega al origen
# saltándose Cloudflare aunque conozca su dirección.
resource "cloudflare_ruleset" "origen" {
  zone_id = var.zona_id
  name    = "SCA encabezado de origen"
  kind    = "zone"
  phase   = "http_request_late_transform"
  rules = [{
    description = "Marca de origen para el ALB"
    expression  = "true"
    action      = "rewrite"
    action_parameters = {
      headers = {
        "X-Origen-SCA" = { operation = "set", value = var.secreto_origen }
      }
    }
    enabled = true
  }]
}
