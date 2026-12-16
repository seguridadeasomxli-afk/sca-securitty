# Costos de operación — SCA System by Inhse Solutions

> **Fecha de consulta de precios:** 16 de diciembre de 2026.
> **Tipo de cambio:** 19.9222 MXN por USD (FIX de Banxico del 11 de diciembre de 2026).
> **Precios sin IVA** salvo donde se indica. AWS factura a empresas mexicanas con IVA del 16 %.
> Los cálculos son reproducibles: `python3 infra/costos/calcular.py` (actualiza ahí los precios).

## Fuentes y nivel de confianza

| Concepto | Fuente | Confianza |
|---|---|---|
| AWS región México Central (`mx-central-1`): Fargate, RDS, ElastiCache (Valkey), ALB, NAT, S3, SES, Secrets Manager, KMS, CloudWatch, EC2, EBS, IPv4 | API pública de precios de AWS (archivos publicados del 3 al 15 de diciembre de 2026) | **Oficial** |
| Almacenamiento RDS Multi-AZ (0.242 USD/GB) | El doble del precio Single-AZ oficial (0.121) | Estimado |
| Cloudflare Pro (25 USD mes a mes, 20 USD/mes pagando el año) | Página de planes de Cloudflare | Lista pública |
| Sentry, Better Stack, 1Password, GitHub Team, Microsoft 365 | Precios de lista conocidos; **verificar al contratar** | Estimado |
| Dominios .com / .com.mx | Comparadores de registradores | Estimado |
| GuardDuty / Security Hub | Depende del volumen de eventos | Estimado |

Todo lo marcado "(est.)" debe confirmarse en la cotización o en la consola antes de comprometer un precio a un cliente.

## Supuestos de dimensionamiento

Diseño para **5 clientes, 50 sitios, 100 casetas y 500 usuarios simultáneos** (pico en cambio de turno):

- Por cliente: 2 tareas de la app de 0.5 vCPU / 1 GB (autoescalan hasta 4), una tarea de respaldo,
  Valkey pequeño, bucket de evidencias (~50 GB el primer año) y su propia base de datos.
- Una instancia PostgreSQL Multi-AZ compartida (cada cliente en su base y con sus roles; ver
  `ARQUITECTURA.md` §7). Clase: `db.t4g.medium` (1–2 clientes), `db.t4g.large` (3–8), `db.m7g.xlarge` (9–20).
- Staging siempre encendido con una celda de prueba; desarrollo en las computadoras (Docker, sin costo).


## 1. Opción principal (AWS México, celdas por cliente)

**Celda por cliente (opción principal, producción)**

| Concepto | USD/mes | MXN/mes |
|---|---:|---:|
| App: 2 tareas Fargate de 0.5 vCPU / 1 GB | 37.84 | 754 |
| Respaldo: 1 tarea Fargate de 0.25 vCPU / 1 GB | 11.16 | 222 |
| Valkey (Redis) cache.t4g.micro | 9.81 | 195 |
| S3 evidencias ~50 GB + peticiones (est.) | 2.51 | 50 |
| Secrets Manager, 8 secretos | 3.20 | 64 |
| Llave KMS propia del cliente | 1.00 | 20 |
| CloudWatch Logs ~5 GB/mes (est.) | 2.65 | 53 |
| Correo SES ~10 000 correos | 1.00 | 20 |
| **Total** | **69.17** | **1,378** |

**Plataforma compartida de producción con 5 clientes**

| Concepto | USD/mes | MXN/mes |
|---|---:|---:|
| RDS PostgreSQL db.t4g.large Multi-AZ | 197.10 | 3,927 |
| Almacenamiento RDS gp3 150 GB Multi-AZ | 36.30 | 723 |
| Respaldo automático RDS más allá del tamaño de la BD (est.) | 5.00 | 100 |
| NAT Gateway x1 + 20 GB | 35.44 | 706 |
| Balanceador ALB + ~2 LCU | 35.64 | 710 |
| IPv4 públicas (3) | 10.95 | 218 |
| Alarmas (20) y logs compartidos | 5.00 | 100 |
| GuardDuty + CloudTrail + Security Hub (est.) | 22.50 | 448 |
| Bucket de respaldos con Object Lock (cuenta aparte) | 4.62 | 92 |
| **Total** | **352.55** | **7,024** |

**Ambiente staging**

| Concepto | USD/mes | MXN/mes |
|---|---:|---:|
| RDS db.t4g.small Single-AZ + 20 GB | 27.24 | 543 |
| App: 1 tarea Fargate 0.5 vCPU / 1 GB (IP pública, sin NAT) | 22.57 | 450 |
| Valkey cache.t4g.micro | 9.81 | 195 |
| ALB + 2 IPv4 | 30.68 | 611 |
| Secretos, KMS, logs, S3 | 7.20 | 143 |
| **Total** | **97.50** | **1,942** |

**Herramientas y servicios externos (fijos)**

| Concepto | USD/mes | MXN/mes |
|---|---:|---:|
| Cloudflare Pro (1 dominio, WAF administrado) | 25.00 | 498 |
| Sentry Team (errores, est.) | 26.00 | 518 |
| Better Stack (monitoreo 1 min + página de estado, est.) | 29.00 | 578 |
| 1Password Business, 2 usuarios (est.) | 16.00 | 319 |
| GitHub Team, 4 usuarios (est.) | 16.00 | 319 |
| Microsoft 365 Business Basic, 3 buzones (est.) | 18.00 | 359 |
| Dominios .com + .com.mx prorrateados (est.) | 7.00 | 139 |
| **Total** | **137.00** | **2,729** |

## 2. Opción económica (un servidor por cliente)

**Servidor por cliente (opción económica)**

| Concepto | USD/mes | MXN/mes |
|---|---:|---:|
| EC2 t3.large (2 vCPU / 8 GB) con el compose endurecido | 63.80 | 1,271 |
| Disco EBS gp3 100 GB | 8.40 | 167 |
| Snapshots EBS diarios (est.) | 3.00 | 60 |
| IPv4 pública | 3.65 | 73 |
| S3 respaldos con Object Lock + evidencias (est.) | 3.00 | 60 |
| Correo SES + logs (est.) | 3.00 | 60 |
| **Total** | **84.85** | **1,690** |

## 3. Proyección para 1, 3, 5 y 20 clientes

**Proyección mensual (USD sin IVA / MXN con IVA 16 %)**

| Clientes | Principal USD | Principal MXN c/IVA | USD por cliente | Económica USD | Económica MXN c/IVA | USD por cliente |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 520 | 12,010 | 520 | 258 | 5,961 | 258 |
| 3 | 773 | 17,867 | 258 | 428 | 9,883 | 143 |
| 5 | 933 | 21,560 | 187 | 597 | 13,805 | 119 |
| 20 | 2,486 | 57,455 | 124 | 1,870 | 43,218 | 94 |

**Anual (12 meses, USD sin IVA)**

| Clientes | Principal | Económica |
|---:|---:|---:|
| 1 | 6,236 | 3,095 |
| 3 | 9,278 | 5,132 |
| 5 | 11,195 | 7,168 |
| 20 | 29,834 | 22,442 |

> Con 5 clientes la opción principal queda en ~933 USD/mes: arriba del presupuesto de 300–800 USD,
> pero en ese punto el costo por cliente es ~187 USD/mes, cubierto por la suscripción. Para el
> arranque (1–3 clientes, 520–773 USD/mes) cabe en el presupuesto.

## 4. Cómo bajar el costo sin bajar la seguridad

| Medida | Ahorro aproximado | Cuándo |
|---|---|---|
| Reserva de RDS a 1 año (sin pago adelantado) | 25–35 % de RDS (est.) | Al cumplir 3 meses estables |
| Compute Savings Plan de Fargate a 1 año | ~20 % de Fargate (est.) | Con 3+ clientes |
| Cloudflare Pro pagado anual | 60 USD/año | Desde el inicio |
| Staging apagado de noche y fin de semana (tareas a 0, RDS detenida) | ~40 USD/mes | Si no hay pruebas nocturnas |
| Correo corporativo solo para 3 buzones (alias para el resto) | — | Desde el inicio |

No se recomienda quitar Multi-AZ, el NAT, el WAF ni los respaldos inmutables: son exactamente lo
que el área de seguridad del cliente va a revisar.

## 5. Modelo "en los servidores del cliente"

Cuando la política del cliente exige alojar en su nube (Azure, AWS propio) o en su centro de datos:

- **La infraestructura la paga el cliente.** Referencia para presupuestarle: una VM de 2 vCPU / 8 GB
  con 100 GB de disco y respaldos (Azure México Central o equivalente). Los precios de Azure **no se
  pudieron verificar** en esta consulta (la API de precios de Azure no estuvo accesible); pídele al
  cliente su cotización o usa la calculadora de Azure.
- **Nuestro costo** es soporte: horas de instalación con Ansible (`infra/ansible`), actualizaciones
  mensuales y monitoreo externo (Better Stack ya incluido en herramientas).
- Sugerencia comercial: cuota de implementación + mensualidad de licencia y soporte por sitio.

## 6. Pagos únicos (no mensuales)

| Concepto | Costo estimado | Nota |
|---|---|---|
| Registro de marca ante el IMPI (una clase) | ~2,800–3,500 MXN por clase + honorarios (est.) | Clases 9 y 42 recomendadas |
| Prueba de penetración externa antes del go-live | 3,000–8,000 USD (est.) | Requisito típico de auditoría corporativa |
| Llaves de seguridad FIDO2 (2 por administrador) | ~50 USD c/u (est.) | Para las cuentas raíz y administradores |
| Tableta y periféricos por caseta | Ver `OPERACION_CASETAS.md` | Normalmente lo paga el cliente |
