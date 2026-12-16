# Inventario de servicios y cuentas

> **Nunca escribas aquí contraseñas, tokens ni llaves.** Solo *dónde* están guardados (bóveda del
> gestor de contraseñas). Actualiza este archivo en el mismo PR que cambie un servicio.
> Titular de todas las cuentas: **In-hse Solutions S.A. de C.V.** · Revisión: trimestral.

| Servicio | Para qué | Cuenta / ID | Correo dueño | Administradores (2+) | MFA | Dónde está la credencial | Plan y costo | Renovación | Pago |
|---|---|---|---|---|---|---|---|---|---|
| AWS — administración | Organización, facturación, SSO | `____________` | admin-nube@ | ______ / ______ | FIDO2 ×2 c/u | 1Password › Nube-Raíz | Pago por uso | — | Tarjeta corporativa |
| AWS — producción | Celdas de clientes | `____________` | admin-nube+prod@ | (por SSO) | FIDO2 | IAM Identity Center | Ver COSTOS.md | — | Consolidado |
| AWS — staging | Pruebas | `____________` | admin-nube+stg@ | (por SSO) | FIDO2 | IAM Identity Center | Ver COSTOS.md | — | Consolidado |
| AWS — respaldos | Bóveda Object Lock | `____________` | admin-nube+bkp@ | (por SSO) | FIDO2 | IAM Identity Center | ~5 USD/mes | — | Consolidado |
| Cloudflare | DNS, WAF, DNSSEC | `____________` | admin-nube@ | ______ / ______ | FIDO2 | 1Password › Nube-Raíz | Pro 25 USD/mes | Mensual/anual | Tarjeta |
| Cloudflare API token | Terraform | Token "terraform-zona" | — | — | — | 1Password › Operación | — | Rotar anual | — |
| Registrador .com | Dominio | `____________` | admin-nube@ | ______ / ______ | FIDO2/TOTP | 1Password › Nube-Raíz | (est.) 11 USD/año | __/__/____ | Auto |
| Akky .mx / .com.mx | Dominio | `____________` | admin-nube@ | ______ / ______ | TOTP | 1Password › Nube-Raíz | (est.) | __/__/____ | Auto |
| GitHub (org) | Código, CI/CD, GHCR | `inhse-solutions` | admin-nube@ | ______ / ______ | FIDO2 | 1Password › Nube-Raíz | Team (est.) | Mensual | Tarjeta |
| Microsoft 365 | Correo corporativo, Teams | Tenant `____________` | admin-nube@ | ______ / ______ | FIDO2 | 1Password › Nube-Raíz | Business Basic (est.) | Anual | Tarjeta |
| Amazon SES | Correo del sistema | Identidad notificaciones.<dominio> | — | — | — | Secrets Manager (por celda) | Pago por uso | — | AWS |
| 1Password Business | Gestor de contraseñas | `____________` | admin-nube@ | ______ / ______ | FIDO2 | Emergency Kit en caja fuerte | (est.) 8 USD/usuario | Anual | Tarjeta |
| Better Stack | Monitoreo y status | `____________` | alertas@ | ______ / ______ | TOTP | 1Password › Operación | (est.) 29 USD/mes | Mensual | Tarjeta |
| Sentry (cuando se integre) | Errores | `____________` | alertas@ | ______ / ______ | TOTP | 1Password › Operación | (est.) 26 USD/mes | Mensual | Tarjeta |
| Tailscale | VPN administrativa | Tailnet `____________` | admin-nube@ | ______ / ______ | SSO Microsoft | — | Gratuito/Starter (est.) | — | — |
| MDM (Microsoft Intune) | Tabletas en kiosco | Tenant M365 | admin-nube@ | ______ / ______ | FIDO2 | — | (est.) por dispositivo | Anual | Tarjeta |
| Mesa de ayuda | Tickets | `____________` | soporte@ | ______ / ______ | TOTP | 1Password › Operación | (est.) | — | — |
| IMPI | Marca "SCA System" | Expediente `______` | admin-nube@ | — | — | Carpeta legal | Pago único | 10 años | — |

## Secretos críticos (ubicación, no valor)

| Secreto | Dónde vive | Copia de resguardo | Quién puede leerlo |
|---|---|---|---|
| `ENCRYPTION_KEY` de cada cliente | Secrets Manager `sca/<entorno>/<cliente>/app` | 1Password › Clientes-<cliente> | Administradores |
| Llave privada **maestra** age (respaldos) | Fuera de línea | Sobre sellado ×2 (caja fuerte + notaría/2º domicilio) | 2 administradores juntos |
| Llave privada **de prueba** age | Secrets Manager `…/respaldo` | 1Password › Operación | Tarea de respaldo |
| Contraseña administrada de RDS | Secrets Manager (rotada por AWS) | — | Administradores |
| Encabezado de origen Cloudflare→ALB | Secrets Manager `sca/plataforma/origen` | — | Administradores |
| Códigos de recuperación de cuentas raíz | Papel | Sobre sellado en caja fuerte | 2 administradores |
