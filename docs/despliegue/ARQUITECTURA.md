# Arquitectura de producción — SCA System by Inhse Solutions

> Consulta de servicios y precios: 16 de diciembre de 2026. Costos en `COSTOS.md`.
> Documentos relacionados: `security/docs/ARQUITECTURA.md` (arquitectura de seguridad de la
> aplicación), `security/docs/MODELO_AMENAZAS.md`, `infra/terraform/README.md`.

## 1. Decisiones principales

| Tema | Decisión | Por qué |
|---|---|---|
| Residencia de datos | **Todo en México**: AWS región México Central (`mx-central-1`, Querétaro, 3 zonas de disponibilidad) | Requisito de iniciar solo en México; precios oficiales verificables; región con RDS, ElastiCache, S3, SES y Fargate |
| Modelo de clientes | **Single-tenant por "celdas"**: cada cliente tiene su base de datos, roles, Valkey, bucket, llave de cifrado, secretos y servicio | La app aísla por *sitio*, no por *empresa*; una celda por cliente da aislamiento fuerte y fácil de explicar a un auditor |
| Opción principal | **Contenedores administrados (ECS Fargate) + PostgreSQL administrado Multi-AZ (RDS)** | Alta disponibilidad sin administrar servidores; parches de BD automáticos; PITR |
| Opción económica | **Un servidor por cliente** con el `docker-compose.prod.yml` endurecido | 45–55 % más barato; sin alta disponibilidad |
| Instalación en servidores del cliente | **El mismo compose + Ansible** en una VM Ubuntu del cliente (Azure, AWS propio, VMware o físico) | Un solo artefacto firmado para los tres modelos |
| Borde | **Cloudflare Pro** (DNS con DNSSEC, WAF administrado + OWASP, límites, DDoS) | Protección perimetral de nivel corporativo a bajo costo |
| Microsoft | **Inicio de sesión con Entra ID (SSO)** sin importar dónde se aloje (`security/OIDC_ENTRA_ID.md`) | La mayoría de los clientes usa Microsoft 365 |
| Correo transaccional | **Amazon SES** en México con subdominio propio | Mismo proveedor y región; DKIM 2048, SPF, DMARC |

### Por qué AWS México y no Azure como opción principal

Los clientes usan sobre todo Microsoft, y por eso Azure se evaluó primero. En la consulta del
16/12/2026: Azure tiene región México Central (Querétaro) con PostgreSQL Flexible Server, pero **no
se pudo confirmar** la disponibilidad de Azure Container Apps en esa región ni verificar precios
oficiales (la API de precios de Azure no fue accesible). AWS México Central sí permitió verificar
todos los precios y servicios, y la app ya soporta S3 y SMTP sin cambios. La integración con
Microsoft no depende del hospedaje: el SSO con Entra ID funciona igual. Si un cliente exige Azure,
se usa el modelo "en servidores del cliente" (§4.3) sobre una VM de Azure México Central.

## 2. Diagrama — opción principal (AWS México)

```mermaid
flowchart TB
  subgraph Usuarios
    T[Tabletas de caseta<br/>modo kiosco + MDM]
    W[Supervisores / monitor<br/>navegador]
  end
  T & W -->|HTTPS TLS 1.2+/1.3, HTTP/3| CF

  subgraph CF[Cloudflare Pro]
    DNS[DNS + DNSSEC + CAA]
    WAF[WAF administrado + OWASP<br/>solo GET/HEAD/POST<br/>límite de intentos en login]
    HDR[Encabezado secreto X-Origen-SCA]
  end

  CF -->|solo rangos IP de Cloudflare| ALB

  subgraph AWS[AWS mx-central-1 — cuenta de PRODUCCIÓN]
    subgraph Pub[Subredes públicas — 2 zonas]
      ALB[Balanceador ALB<br/>TLS 1.3, regla por cliente:<br/>host + encabezado + método]
      NAT[NAT Gateway]
    end
    subgraph Priv[Subredes privadas — 2 zonas]
      subgraph C1[Celda cliente A]
        A1[App tarea 1] --- A2[App tarea 2]
        AR[Respaldo cada hora]
      end
      subgraph C2[Celda cliente B]
        B1[App tarea 1] --- B2[App tarea 2]
        BR[Respaldo cada hora]
      end
    end
    subgraph Datos[Subredes de datos — sin internet]
      RDS[(PostgreSQL 16 Multi-AZ<br/>una base y roles por cliente<br/>TLS obligatorio, pgaudit, PITR 14 días)]
      VA[(Valkey A)]
      VB[(Valkey B)]
    end
    S3A[(S3 evidencias A<br/>KMS de A, versionado)]
    S3B[(S3 evidencias B<br/>KMS de B, versionado)]
    SM[Secrets Manager<br/>secretos por cliente]
    ECR[ECR privado<br/>imágenes firmadas]
    SES[SES correo]
    CW[CloudWatch Logs<br/>GuardDuty, CloudTrail]
  end

  ALB --> A1 & A2 & B1 & B2
  A1 & A2 --> RDS & VA & S3A
  B1 & B2 --> RDS & VB & S3B
  AR & BR --> RDS
  subgraph BK[Cuenta AWS de RESPALDOS]
    VAULT[(Bóveda S3 Object Lock<br/>COMPLIANCE 35 días)]
  end
  AR & BR -->|cifrado age| VAULT
```

Puntos clave para el auditor del cliente:

- **Nadie llega al origen sin pasar por Cloudflare**: el ALB solo acepta IPs de Cloudflare y la
  petición debe traer el encabezado secreto; si no, responde 403.
- **Datos aislados por cliente**: base de datos con roles propios (`sca_<cliente>_app`, sin acceso a
  las demás bases), llave KMS propia, bucket propio, Valkey propio, secretos propios.
- **La app nunca tiene la credencial del dueño del esquema**: las migraciones corren en una tarea
  aparte (`SCA_MIGRATE_ONLY`) con otro secreto y otro rol de ejecución.
- **Respaldos inmutables en otra cuenta**: ni un administrador de producción comprometido puede
  borrarlos durante 35 días.

## 3. Ambientes

| Ambiente | Dónde | Datos | Para qué | Diferencias con producción |
|---|---|---|---|---|
| **Desarrollo** | Computadoras del equipo (`docker compose`, `scripts/iniciar-demo.sh`) | Ficticios (seed) | Programar y probar | Sin nube |
| **Staging** | Cuenta AWS separada, mismo Terraform (`infra/terraform/environments/staging`) | Ficticios | Prueba final, pruebas de carga, ensayo de restauración y de reversión | BD Single-AZ pequeña, sin NAT (tareas con IP pública y grupo de seguridad cerrado), 1 tarea |
| **Producción** | Cuenta AWS de producción | Reales de clientes | Operación | — |

Las tres usan **la misma imagen firmada**: lo que se probó en staging es, byte por byte, lo que llega
a producción (se copia por digest). Hostnames: producción `<cliente>.<dominio>`; staging
`<cliente>-staging.<dominio>`.

Organización de cuentas AWS (AWS Organizations):

```mermaid
flowchart LR
  M[Cuenta de administración<br/>facturación, SSO, SCPs] --> P[Producción]
  M --> S[Staging]
  M --> R[Respaldos y bitácoras<br/>Object Lock]
```

## 4. Opciones de hospedaje

### 4.1 Opción A — principal: contenedores administrados (descrita arriba)

- **Ventajas:** alta disponibilidad (2+ tareas en 2 zonas, BD Multi-AZ con conmutación automática),
  despliegues sin tiempo fuera, parches de BD y del sistema operativo a cargo de AWS, escalado
  automático, PITR, aislamiento por cliente, evidencias auditables (CloudTrail, GuardDuty).
- **Desventajas:** más caro con 1 cliente (~520 USD/mes); requiere manejar Terraform.
- **SLA ofrecible:** 99.9 % mensual (ver `docs/legal/SLA.md`).

### 4.2 Opción B — económica: un servidor por cliente

```mermaid
flowchart LR
  U[Usuarios] --> CF[Cloudflare Pro] -->|solo IPs de Cloudflare, cert. de origen| VM
  subgraph VM[VM Ubuntu 24.04 — t3.large en AWS México]
    CADDY[Caddy] --> APP[App] --> PG[(PostgreSQL)]
    APP --> RD[(Redis)]
    BKP[Respaldo cada hora] --> PG
  end
  BKP -->|cifrado age| S3[(S3 con Object Lock)]
  ADM[Integrador] -->|Tailscale / WireGuard| VM
```

- Terraform `infra/terraform/modules/vm-cliente` + Ansible `infra/ansible` (endurecimiento CIS,
  firewall, fail2ban, actualizaciones automáticas, auditd, Lynis).
- **Ventajas:** ~85 USD/mes por cliente; idéntico al modelo en servidores del cliente.
- **Desventajas:** un solo servidor (sin alta disponibilidad); RTO de horas si falla la VM
  (instantáneas diarias + respaldos lógicos cada hora); parches del SO bajo nuestra responsabilidad.
- **SLA ofrecible:** 99.5 % mensual.

### 4.3 Modelo C — en los servidores del cliente (o mixto)

El cliente provee una VM (Azure México Central, su AWS, VMware o físico) y nosotros instalamos con
Ansible el mismo compose firmado. Acceso por la VPN que el cliente autorice (Tailscale, WireGuard o
su VPN corporativa). Respaldos a su almacenamiento compatible con S3 o al nuestro si lo autoriza.
**Mixto:** producción en la nube del cliente y staging/DRP con nosotros, o al revés.

Responsabilidades (para el contrato): el cliente administra hardware, hipervisor, red y su
firewall; nosotros, el sistema operativo endurecido (si nos da acceso), los contenedores, la app,
las actualizaciones y el monitoreo.

### 4.4 PaaS (Render, Railway, Fly.io y similares) — descartado

No ofrecen región en México para la base de datos ni el aislamiento y las evidencias que pide una
auditoría corporativa (cuentas separadas, Object Lock, bitácoras de acceso administrativo).

### 4.5 Cuándo migrar de B a A

Pasar a la opción principal cuando ocurra cualquiera: un cliente pide **SLA 99.9 %**, su auditoría
exige **BD administrada/Multi-AZ**, hay **más de 3–5 clientes** (operar muchas VM cuesta más horas
que la diferencia de precio), o una caída de una VM ya afectó la operación.

## 5. Dimensionamiento (5 clientes, 50 sitios, 100 casetas, 500 usuarios simultáneos)

| Componente | Inicio | Crecimiento |
|---|---|---|
| App por cliente | 2 × (0.5 vCPU, 1 GB) | Autoescala por CPU 60 % hasta 4 (cambio de turno) |
| Tiempo real | SSE + PostgreSQL LISTEN/NOTIFY | Escala horizontal sin adaptador: cada tarea escucha a la BD |
| PostgreSQL | db.t4g.medium Multi-AZ (1–2 clientes) → db.t4g.large (3–8) | db.m7g.xlarge (9–20) o instancia dedicada para un cliente grande |
| Valkey por cliente | cache.t4g.micro | 2 nodos con conmutación para clientes con SLA 99.9 % |
| Evidencias | ~50 GB/cliente/año | S3 sin límite práctico |
| Prueba de carga | 1 000 usuarios (2× pico) con k6: `tests/carga/sca.k6.js` | Repetir antes de cada cliente grande |

## 6. Tiempo real y alta disponibilidad

- El monitor usa **SSE** (`/api/live`, ping cada 20 s); el ALB tiene tiempo de espera de 120 s.
  Los eventos salen de PostgreSQL (`pg_notify` en la misma transacción) y **cada tarea escucha a la
  BD**, así que con 2, 4 o 10 tareas todos los monitores reciben todo (no hace falta adaptador de
  Redis como en Socket.IO).
- Si una tarea muere, el navegador reconecta solo a otra; las tabletas siguen registrando sin
  conexión (cola cifrada) y sincronizan al volver.
- El programador interno usa candados en Valkey: solo una tarea ejecuta cada trabajo.
- RDS Multi-AZ conmuta en 1–2 minutos; la app reintenta conexiones.

## 7. Base de datos compartida, roles por cliente (D-055)

En la instancia RDS cada cliente tiene su base `sca_<cliente>` y sus roles
`sca_<cliente>_owner` (migraciones), `sca_<cliente>_app` (la app), `sca_<cliente>_readonly` y
`sca_<cliente>_backup`. Los roles de una base **no tienen CONNECT** a las demás (verificado en esta
entrega: el rol de un cliente recibe "permission denied" en la base de otro). La migración
`20261216180000_per_database_roles` define `sca_role()` para que los privilegios (bitácora inmutable,
`backup_runs`, etc.) se apliquen al rol correcto de cada base. En la base `sca` (desarrollo y compose)
los nombres siguen siendo `sca_app`, `sca_readonly`, `sca_backup`.

En RDS el respaldo usa `pg_dump --enable-row-security` (`BACKUP_PG_DUMP_ROW_SECURITY=true`) porque
el rol de respaldo se crea sin BYPASSRLS; la política `site_scope` deja leer todo cuando la sesión no
fija `sca.site_ids`, así que el respaldo es completo (verificado).

**Cliente premium:** instancia RDS dedicada (módulo `plataforma` aparte) cuando lo exija su contrato.

## 8. Multi-tenant compartido — decisión diferida

Una sola instalación para todos los clientes sería más barata a partir de ~20 clientes, pero la app
aísla por sitio y no por empresa: requeriría una capa de inquilino (columna, RLS por inquilino,
pruebas IDOR por inquilino). Se revisará al llegar a 15–20 clientes.

## 9. Despliegue continuo

```mermaid
flowchart LR
  PR[Pull request<br/>revisión + firmas] --> SEG[seguridad.yml<br/>pruebas, SAST, dependencias,<br/>secretos, E2E, Trivy, SBOM]
  SEG -->|main| IMG[Imágenes firmadas<br/>Cosign + SBOM en GHCR]
  IMG --> STG[deploy.yml → staging<br/>verifica firma, copia digest a ECR,<br/>respaldo → migración → rolling]
  STG --> SMK[Pruebas de humo<br/>scripts/healthcheck.sh]
  SMK --> APR{Aprobación manual<br/>ambiente produccion}
  APR --> PRD[Producción<br/>mismo digest]
  PRD -->|falla| REV[Reversión automática<br/>circuit breaker o un comando]
```

Detalle y procedimiento en `runbooks/01_despliegue_y_reversion.md`.

## 10. Monitoreo

| Qué | Herramienta | Alerta |
|---|---|---|
| Disponibilidad cada minuto: app, `/api/health`, login, `/api/live` | Better Stack (página pública `status.<dominio>`) | Correo + Teams + SMS/llamada con escalamiento |
| Errores de la app (sin datos personales) | Sentry — **pendiente**: la app aún no trae el SDK; integrarlo con `beforeSend` que quite datos personales (mismo enmascarado de `src/lib/log.ts`) | Correo / Teams |
| CPU, memoria, conexiones de BD, latencia ALB, 5xx, tareas sanas | CloudWatch + alarmas | SNS → correo / Teams |
| Bitácoras JSON con `requestId` (D-S22) | CloudWatch Logs (1 año) → exportable a SIEM del cliente | — |
| Amenazas en la cuenta | GuardDuty + CloudTrail + Security Hub | Correo de seguridad |
| Certificados, encabezados, métodos | `scripts/healthcheck.sh` (en cada despliegue y diario) | Falla del job |
| Respaldos y prueba de restauración | `backup_runs` + alerta de la app a los 35 días sin prueba | Alerta en la app + correo |
