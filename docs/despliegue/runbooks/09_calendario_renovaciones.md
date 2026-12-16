# 09 · Calendario de renovaciones

> Revísalo el primer martes de cada mes (`10_mantenimiento_mensual.md`). Crea recordatorios en el
> calendario compartido de `admin-nube@` 60, 30 y 7 días antes de cada fecha.

| Concepto | Proveedor | Vence / renueva | Renovación automática | Responsable | Acción previa |
|---|---|---|---|---|---|
| Dominio .com | Cloudflare Registrar | __/__/____ | Sí | Administración | Verificar tarjeta vigente |
| Dominio .mx / .com.mx | Akky | __/__/____ | Sí | Administración | Verificar tarjeta vigente |
| Cloudflare Pro (anual) | Cloudflare | __/__/____ | Sí | Administración | — |
| Microsoft 365 | Microsoft | __/__/____ | Sí | Administración | Ajustar número de licencias |
| 1Password Business | 1Password | __/__/____ | Sí | Administración | Revisar miembros |
| GitHub Team | GitHub | Mensual | Sí | Integrador | Revisar miembros |
| Better Stack | Better Stack | Mensual | Sí | Integrador | — |
| Reserva RDS (si se compra) | AWS | __/__/____ | **No** | Integrador | Decidir renovación 30 días antes |
| Savings Plan (si se compra) | AWS | __/__/____ | **No** | Integrador | Ídem |
| Certificados TLS (ACM, Cloudflare, origen) | AWS / Cloudflare | Automático | Sí | Integrador | `healthcheck.sh` vigila días restantes |
| Certificado de origen Cloudflare (VM) | Cloudflare | 15 años desde emisión | No | Integrador | — |
| Token API de Cloudflare | Cloudflare | Anual (rotar) | No | Integrador | `03_rotacion_secretos.md` |
| Rotación de secretos semestral | — | Ene / Jul | No | Integrador | `03_rotacion_secretos.md` |
| Pentest externo | Proveedor | Anual: __/__/____ | No | Dirección | Cotizar 60 días antes |
| Marca IMPI | IMPI | 10 años: __/__/____ | No | Legal | Declaración de uso a los 3 años |
| Revisión de avisos de privacidad y contratos | Abogado | Anual | No | Legal | — |
| Llaves FIDO2 (inventario) | — | Semestral | — | Dirección | Verificar que las de respaldo funcionan |
