# Guía paso a paso — Puesta en producción de SCA System by Inhse Solutions

> **Para quién:** dirección de In-hse Solutions y el integrador que opera la plataforma.
> **Consulta de precios y servicios:** 16/12/2026. Lo marcado *(est.)* es estimado: confírmalo al contratar.
> Las pantallas de los proveedores cambian; si un botón tiene otro nombre, busca la opción equivalente.

Cada paso lleva una etiqueta:

- **[ACCIÓN HUMANA]** — lo hace una persona: clics exactos y datos que necesita.
- **[AUTOMATIZADO]** — lo hace un script o el pipeline del repositorio.
- **[VERIFICACIÓN]** — cómo comprobar que quedó bien (guarda captura o salida como evidencia).

Convenciones: el dominio de ejemplo es `scasystem.mx` (cámbialo por el que se compre); `piloto` es
el identificador del primer cliente. Todo lo que diga "gestor de contraseñas" se guarda en la bóveda
corporativa (etapa 1.3), **nunca** en correos, chats, documentos o el repositorio.

---

## Etapa 1 — Cuentas y fundamentos (≈1 semana)

### 1.1 Correos genéricos de la empresa

**[ACCIÓN HUMANA]** Antes de abrir cualquier cuenta de proveedor, crea estos buzones o alias en el
correo corporativo (etapa 2.4; mientras tanto puede ser temporal en el correo actual de la empresa):

| Correo | Uso | Quién lo recibe |
|---|---|---|
| `admin-nube@` | Dueño de AWS, Cloudflare, GitHub, registrador | Dirección + integrador |
| `facturacion@` | Facturas y alertas de gasto | Administración |
| `seguridad@` | `security.txt`, reportes de vulnerabilidades, GuardDuty | Integrador + dirección |
| `alertas@` | Monitoreo (Better Stack, CloudWatch) | Guardia del integrador |
| `dmarc@` | Reportes DMARC, TLS-RPT y CAA | Integrador |
| `privacidad@` | Derechos ARCO y avisos de privacidad | Responsable de datos personales |
| `soporte@` | Tickets de clientes | Mesa de ayuda |

Regla: **ninguna cuenta de proveedor a nombre o correo personal**. Si alguien sale de la empresa,
las cuentas siguen siendo de la empresa.

### 1.2 Dos administradores como mínimo

**[ACCIÓN HUMANA]** Define dos personas (por ejemplo, director y responsable del integrador) que
serán administradoras de cada servicio. Anótalas en `INVENTARIO_SERVICIOS.md`.

### 1.3 Gestor de contraseñas corporativo

**[ACCIÓN HUMANA]** Contrata **1Password Business** *(est. 8 USD/usuario/mes)* o Bitwarden Teams.
1. Entra a 1password.com → *Sign up* → *Business* → correo `admin-nube@`.
2. Crea las bóvedas: `Nube-Raíz` (solo los 2 administradores), `Operación` (integrador),
   `Clientes-<cliente>` (una por cliente).
3. Activa *Require two-factor authentication* para todos los miembros.
4. Exporta el **Emergency Kit** de cada administrador, imprímelo y guárdalo en sobre sellado en
   caja fuerte.

### 1.4 Llaves de seguridad FIDO2

**[ACCIÓN HUMANA]** Compra **dos llaves FIDO2 por administrador** (YubiKey 5 NFC o similar,
*est. 50 USD c/u*): una de uso diario y una de respaldo en caja fuerte. Se usan como segundo factor
en AWS (cuenta raíz y usuarios), Cloudflare, GitHub, el registrador y el gestor de contraseñas.

### 1.5 Medio de pago y facturación

**[ACCIÓN HUMANA]** Tarjeta **corporativa** a nombre de In-hse Solutions (no personal), con límite
acorde (sugerido 1,500 USD/mes). Para facturas con RFC: en AWS, *Billing → Tax settings* captura el
RFC y la razón social; AWS México emite CFDI *(verificar disponibilidad al dar de alta)*.

### 1.6 Cuentas AWS (AWS Organizations)

**[ACCIÓN HUMANA]**
1. aws.amazon.com → *Create an AWS Account* → correo `admin-nube@`, nombre de cuenta
   `inhse-sca-administracion`, tipo **Business**, datos fiscales de In-hse Solutions.
2. Inicia sesión como raíz → menú de la cuenta → *Security credentials* → *Assign MFA device* →
   *Security key* → registra **las dos** llaves FIDO2 del primer administrador (y luego las del segundo).
3. *Billing and Cost Management → Budgets → Create budget* → *Monthly cost budget* de 900 USD con
   alertas al 50 %, 80 % y 100 % a `facturacion@` y `admin-nube@`. Activa también *Cost Anomaly Detection*.
4. *AWS Organizations → Create organization*. Luego *Add an AWS account → Create* tres cuentas:
   `inhse-sca-produccion`, `inhse-sca-staging`, `inhse-sca-respaldos` (correos con alias, p. ej.
   `admin-nube+prod@`).
5. *IAM Identity Center → Enable* en la región **México (Central)**. Crea usuarios para los
   administradores (con MFA FIDO2 obligatorio: *Settings → Authentication → MFA → Require*), grupo
   `Administradores` con *AdministratorAccess* en las 4 cuentas y grupo `Integrador` con
   *PowerUserAccess* en staging y producción.
6. Guarda los IDs de las 4 cuentas en `INVENTARIO_SERVICIOS.md`. **A partir de aquí nadie usa la
   cuenta raíz** (solo emergencias).
7. En la cuenta de administración: *Organizations → Policies → Service control policies* → crea una
   SCP que niegue regiones fuera de `mx-central-1` (salvo servicios globales: IAM, CloudFront,
   Route 53, Support) y aplícala a producción y staging — garantiza la residencia en México.

**[VERIFICACIÓN]** Entra por el portal de IAM Identity Center y cambia entre las cuentas; intenta
crear un bucket S3 en `us-east-1` desde staging: debe ser **denegado** por la SCP.

### 1.7 GitHub (organización)

**[ACCIÓN HUMANA]**
1. github.com → *+ → New organization* → plan **Team** *(est. 4 USD/usuario/mes)* → nombre
   `inhse-solutions`, correo `admin-nube@`.
2. *Settings → Authentication security → Require two-factor authentication*.
3. Transfiere el repositorio actual a la organización: repositorio → *Settings → General →
   Transfer ownership* (o importa). Mantén el repositorio **privado**.
4. Agrega a los 2 administradores como *Owners* y al resto como *Members* con el mínimo permiso.

### 1.8 Cloudflare

**[ACCIÓN HUMANA]** dash.cloudflare.com → *Sign up* con `admin-nube@` → *My Profile →
Authentication → Security Keys* → registra las llaves FIDO2. *Manage Account → Members* → invita al
segundo administrador (*Super Administrator*).

### 1.9 Inventario

**[AUTOMATIZADO]** No aplica. **[ACCIÓN HUMANA]** Llena `INVENTARIO_SERVICIOS.md` con cada cuenta
creada (sin contraseñas: solo dónde está guardada).

**[VERIFICACIÓN]** Etapa terminada cuando: 4 cuentas AWS con MFA FIDO2, presupuesto con alertas,
organización GitHub con 2FA obligatorio, Cloudflare con 2 administradores, inventario lleno.

---

## Etapa 2 — Dominio, DNS y correo (≈3–5 días)

### 2.1 Elegir nombre y extensiones

**[ACCIÓN HUMANA]**
- Busca disponibilidad de 2–3 opciones cortas y fáciles de dictar por radio (p. ej. `scasystem`,
  `inhse-sca`). Compra **`.com` y `.com.mx`** del mismo nombre (y `.mx` si está libre) para evitar
  suplantación; usa uno como principal y redirige los otros.
- **Marca:** busca en el sistema MARCia del IMPI (marcia.impi.gob.mx) que "SCA System" no esté
  registrada en clases 9 (software) y 42 (servicios de software). Registra la marca *(est. 2,800–
  3,500 MXN por clase + honorarios)*. Hazlo a nombre de la razón social vigente.

### 2.2 Registrador — comparación

| Registrador | .com | .mx / .com.mx | DNSSEC | Bloqueo / privacidad | Comentario |
|---|---|---|---|---|---|
| **Cloudflare Registrar** | Precio de costo (~10–11 USD/año, est.) | Soporte de .mx **no confirmado** | Un clic | Bloqueo y privacidad incluidos | Recomendado para `.com` |
| **Akky (NIC México)** | Sí | Sí (registro oficial de .mx) | Sí | Bloqueo disponible | Recomendado para `.mx` y `.com.mx` |
| Hostinger | Barato el 1er año, renovación más cara | Sí | Limitado | Privacidad incluida | Aceptable; delegar DNS a Cloudflare |
| GoDaddy | Promociones y renovación cara | Sí | De pago en algunos planes | Sí | No recomendado por costo de renovación |
| OVH | Sí | Renovación .mx ~73 USD/año | Sí | Sí | Caro para .mx |

**Recomendación:** `.com` en Cloudflare Registrar; `.mx` y `.com.mx` en Akky. Si el equipo prefiere
un solo proveedor, Hostinger funciona siempre que el **DNS se delegue a Cloudflare** (paso 2.3).

**[ACCIÓN HUMANA]** Al comprar:
1. Titular: **In-hse Solutions S.A. de C.V.**, correo `admin-nube@` (nunca personal).
2. Activa **renovación automática** con la tarjeta corporativa y periodo de **2–3 años**.
3. Activa **bloqueo de transferencia** (*Transfer lock / Registrar lock*) y **privacidad WHOIS**.
4. Registra la fecha de vencimiento en `runbooks/09_calendario_renovaciones.md`.

### 2.3 DNS en Cloudflare

**[ACCIÓN HUMANA]**
1. Cloudflare → *Add a domain* → `scasystem.mx` → plan **Pro** *(25 USD/mes o 20 USD/mes anual)*.
2. Cloudflare muestra dos *nameservers* (p. ej. `xxx.ns.cloudflare.com`). En el registrador
   (Akky/Hostinger): *Dominios → DNS / Servidores de nombres → Personalizados* → pega los dos.
   (En Cloudflare Registrar esto es automático.)
3. Espera el correo "Your domain is now active on Cloudflare" (minutos a 48 h).
4. Cloudflare → *Overview* → copia el **Zone ID** (lo usa Terraform).
5. *My Profile → API Tokens → Create Token → Custom token*: permisos `Zone:DNS:Edit`,
   `Zone:Zone Settings:Edit`, `Zone:Zone WAF:Edit`, `Zone:Config Rules:Edit`,
   `Zone:Transform Rules:Edit`, `Zone:DNSSEC:Edit`, solo para esta zona; guárdalo en la bóveda como
   `CLOUDFLARE_API_TOKEN`.

**[AUTOMATIZADO]** Terraform (`modules/cloudflare-zona`, etapa 3) configura: DNSSEC, TLS estricto
mínimo 1.2, TLS 1.3, HTTP/3, HTTPS siempre, **CAA** (solo Amazon y Let's Encrypt pueden emitir),
DMARC, TLS-RPT, WAF administrado de Cloudflare + OWASP, bloqueo de métodos que no sean
GET/HEAD/POST (SEC-031), límite de 20 intentos/min por IP en login y recuperación, y el
encabezado secreto hacia el origen.

**[ACCIÓN HUMANA]** DNSSEC: después del `terraform apply`, Cloudflare → *DNS → Settings → DNSSEC*
muestra el registro **DS**. Si el dominio NO está en Cloudflare Registrar, cópialo en el
registrador (*DNSSEC → Agregar DS*: Key Tag, Algorithm 13, Digest Type 2, Digest).

**[VERIFICACIÓN]**
- `dig +dnssec scasystem.mx` muestra la bandera `ad` (o usa dnsviz.net: todo en verde).
- `dig CAA scasystem.mx` lista `amazon.com` y `letsencrypt.org`.

### 2.4 Esquema de subdominios

| Subdominio | Para qué | Dónde apunta |
|---|---|---|
| `scasystem.mx`, `www` | Sitio comercial | Hospedaje del sitio web (fuera del SCA) |
| `<cliente>.scasystem.mx` | Producción de cada cliente (p. ej. `piloto`, `acme`) | ALB de producción (Terraform) |
| `<cliente>-staging.scasystem.mx` | Pruebas del cliente | ALB de staging (Terraform) |
| `status.scasystem.mx` | Página de estado pública | Better Stack (CNAME, paso 8.4) |
| `notificaciones.scasystem.mx` | Remitente de correos del sistema (SES) | Terraform (DKIM, SPF, MAIL FROM) |
| `app`, `api`, `files`, `staging` | Reservados (no usar como cliente) | — |

Se usa un nivel (`<cliente>.dominio`) porque el certificado gratuito de Cloudflare cubre
`*.dominio` pero no `*.algo.dominio`. Si un cliente quiere su propio dominio (p. ej.
`accesos.cliente.com`), se agrega como *Custom Hostname* (Cloudflare for SaaS, costo adicional) o
el cliente crea un CNAME a `<cliente>.scasystem.mx` y se agrega su nombre al certificado.

### 2.5 Correo corporativo

**[ACCIÓN HUMANA]** Recomendado **Microsoft 365 Business Basic** *(est. 6–7 USD/usuario/mes)*
porque los clientes usan Microsoft (Teams para alertas y coordinación). Google Workspace es
equivalente.
1. admin.microsoft.com → comprar → dominio `scasystem.mx` → el asistente pide registros DNS.
2. En Cloudflare → *DNS → Records* crea exactamente los que indica Microsoft: `MX` (sin proxy),
   `TXT` de SPF `v=spf1 include:spf.protection.outlook.com -all`, `CNAME autodiscover`, y los
   `CNAME selector1._domainkey` y `selector2._domainkey`. Luego en *Microsoft Defender → Email &
   collaboration → Policies → DKIM* activa la firma.
3. Crea los buzones/alias de la etapa 1.1 y activa MFA para todos (*Entra ID → Security defaults*).

### 2.6 Correo transaccional del sistema

| Servicio | Región México | Precio aprox. | Comentario |
|---|---|---|---|
| **Amazon SES** | **Sí** (`mx-central-1`) | 0.10 USD por 1,000 correos | Recomendado: misma nube y región, sin llaves de terceros |
| Resend | No (EE. UU./UE) | Plan gratuito pequeño, luego ~20 USD/mes (est.) | Buena experiencia de desarrollo |
| Postmark | No | ~15 USD/mes 10k (est.) | Excelente entregabilidad |
| SendGrid | No | Plan gratuito limitado (est.) | Más ruido en cuentas compartidas |

**[AUTOMATIZADO]** Terraform crea la identidad `notificaciones.scasystem.mx` con DKIM de 2048 bits,
SPF y MAIL FROM `rebotes.notificaciones…`.

**[ACCIÓN HUMANA]** SES empieza en *sandbox* (solo envía a direcciones verificadas): en la cuenta de
producción → *Amazon SES → Account dashboard → Request production access* → tipo *Transactional*,
URL del sitio, descripción: "Avisos de llegada de visitantes, recuperación de contraseña y alertas
de seguridad a usuarios registrados por sus empresas; sin listas de marketing; rebotes y quejas
se procesan con SNS". Respuesta típica en 24 h.

**[AUTOMATIZADO]** Credenciales SMTP: `scripts/rotate-secrets.sh aws ses produccion` crea la llave,
deriva la contraseña SMTP y la guarda en los secretos de cada cliente.

### 2.7 DMARC por etapas, MTA-STS y TLS-RPT

- Semana 0: `dmarc_politica = "none"` (solo reportes a `dmarc@`).
- Semanas 2–4: revisa reportes (p. ej. con dmarcian o Postmark DMARC, gratuitos); si solo aparecen
  Microsoft 365 y SES, cambia a `"quarantine"` y aplica Terraform.
- Semanas 6–8: `"reject"`.
- **MTA-STS** (para el correo corporativo entrante): publica `TXT _mta-sts` con `v=STSv1; id=<fecha>`
  y la política en `https://mta-sts.scasystem.mx/.well-known/mta-sts.txt` (puede servirse con un
  Worker de Cloudflare; contenido: `version: STSv1`, `mode: testing` → luego `enforce`,
  `mx: *.mail.protection.outlook.com`, `max_age: 604800`). TLS-RPT ya lo crea Terraform.

**[VERIFICACIÓN]** Envía un correo de recuperación de contraseña a la dirección que da
**mail-tester.com**: meta **10/10**. En la cabecera del correo recibido: `spf=pass`, `dkim=pass`,
`dmarc=pass`.

---

## Etapa 3 — Infraestructura (≈1 semana)

Requisitos en la computadora del integrador: Terraform ≥ 1.10 (u OpenTofu ≥ 1.10), AWS CLI v2,
`jq`, `psql` 16, Ansible ≥ 2.16 (solo opción económica). Sesión AWS con IAM Identity Center
(`aws configure sso`).

### 3.1 Estado remoto de Terraform

**[AUTOMATIZADO]** En cada cuenta (producción y staging):
```bash
cd infra/terraform/bootstrap && terraform init && terraform apply -var nombre=sca-prod
```
Crea el bucket del estado cifrado con KMS, versionado, solo TLS y con bloqueo nativo de S3.

**[VERIFICACIÓN]** `aws s3api get-bucket-encryption --bucket <bucket>` muestra `aws:kms`.

### 3.2 Llaves de respaldo (age)

**[ACCIÓN HUMANA]** Sigue `security/RESPALDOS.md` §2: genera la **llave maestra** en una
computadora fuera de línea (la privada se imprime y va en sobre sellado en dos lugares + bóveda
`Nube-Raíz`) y la **llave de prueba** (su privada va a Secrets Manager para la restauración
mensual automática). Las **públicas** van en `age_destinatarios` de Terraform.

### 3.3 Secreto del encabezado de origen

**[ACCIÓN HUMANA]** En la cuenta de producción:
```bash
aws secretsmanager create-secret --name sca/plataforma/origen --secret-string "{\"X_ORIGEN_SCA\":\"$(openssl rand -hex 32)\"}"
```
Antes de cada `terraform apply`:
```bash
export TF_VAR_secreto_origen=$(aws secretsmanager get-secret-value --secret-id sca/plataforma/origen --query SecretString --output text | jq -r .X_ORIGEN_SCA)
```

### 3.4 Aplicar producción y staging

**[ACCIÓN HUMANA]** Copia `terraform.tfvars.example` → `terraform.tfvars` y `backend.hcl.example` →
`backend.hcl` en `environments/produccion` y `environments/staging`; llena dominio, Zone ID, IDs de
cuentas, repositorio y clientes. La primera vez, `imagenes` puede apuntar a la última imagen
firmada de GHCR copiada a ECR (etapa 4.4 lo automatiza).

**[AUTOMATIZADO]**
```bash
cd infra/terraform/environments/produccion
terraform init -backend-config=backend.hcl
terraform test            # plan con proveedores simulados (sin tocar la nube)
terraform plan -out plan.tfplan
terraform apply plan.tfplan
```
Repite en `environments/staging`. Ver `infra/terraform/README.md` para el orden y el detalle.

**[VERIFICACIÓN]**
- Consola AWS → RDS: instancia `sca-prod` **Multi-AZ: Yes**, *Encryption: Enabled*.
- S3 → bucket de respaldos (cuenta de respaldos) → *Properties → Object Lock: Enabled, Compliance, 35 days*.
- `curl -I https://<IP o DNS del ALB>` → sin respuesta útil (solo Cloudflare entra).

### 3.5 Alta del primer cliente (base, roles y secretos)

**[AUTOMATIZADO]** `infra/scripts/alta-cliente.sh produccion piloto admin admin@cliente.com` (ver
`runbooks/05_alta_cliente.md`): crea `sca_piloto`, roles de mínimo privilegio y escribe los
secretos en Secrets Manager sin que nadie los vea.

### 3.6 Opción económica o servidores del cliente

**[AUTOMATIZADO]** VM en AWS: `modules/vm-cliente`. VM del cliente (Azure/VMware): el cliente la
crea con Ubuntu 24.04, 2 vCPU, 8 GB, 100 GB SSD cifrado, y aplica `infra/ansible/cloud-init.yaml`
como *custom data*. Después:
```bash
cd infra/ansible
ansible-playbook -i inventario/piloto.local.yml site.yml --ask-vault-pass
```
**[ACCIÓN HUMANA]** En el firewall de la nube del cliente (NSG de Azure, Security Group): permite
**443 solo desde los rangos IP de Cloudflare** (cloudflare.com/ips) — Docker publica puertos por
encima de UFW, así que este filtro debe estar en la nube/firewall perimetral. SSH solo por VPN.
Certificado: Cloudflare → *SSL/TLS → Origin Server → Create Certificate* (15 años) → guarda PEM y
llave en el vault de Ansible (`origen_certificado`, `origen_llave`).

**[VERIFICACIÓN]** Al final del playbook: índice Lynis ≥ 75 y `https://<cliente>.dominio/api/health` = 200.

---

## Etapa 4 — CI/CD y primer despliegue a staging (≈3–5 días)

### 4.1 Protección de ramas y commits firmados

**[ACCIÓN HUMANA]** Repositorio → *Settings → Rules → Rulesets → New branch ruleset* sobre `main`
(detalle en `security/PROTECCION_RAMAS.md`):
- *Require a pull request* con 1 aprobación y *Dismiss stale approvals*; *Require review from Code Owners*.
- *Require status checks*: todos los jobs de `seguridad`.
- *Require signed commits* (cada persona: *Settings → SSH and GPG keys → New SSH key → Signing key*
  y `git config commit.gpgsign true`).
- *Block force pushes* y *Restrict deletions*.

### 4.2 Ambientes de GitHub

**[ACCIÓN HUMANA]** *Settings → Environments*:
1. `staging` → *Deployment branches: Selected → main*. Variable `AWS_ROLE_ARN` = salida
   `rol_despliegue` de Terraform staging.
2. `produccion` → *Required reviewers*: los 2 administradores (*Prevent self-review* activado),
   *Deployment branches: main*, variable `AWS_ROLE_ARN` de producción.
3. *Settings → Secrets and variables → Actions → Variables* → `DESPLIEGUE_ACTIVO = true` (actívalo
   cuando staging ya exista).

### 4.3 Flujo

**[AUTOMATIZADO]** Cada merge a `main`: `seguridad.yml` (pruebas, SAST, dependencias, secretos,
E2E, Trivy, SBOM) → imágenes firmadas con Cosign → `deploy.yml` a **staging**: verifica la firma,
copia el mismo digest a ECR, respaldo → migración → actualización gradual → `healthcheck.sh` →
espera **aprobación** → producción.

### 4.4 Versionado y notas de versión

- **SemVer**: `MAYOR.MENOR.PARCHE` (MAYOR = cambio que exige acción del cliente; MENOR = función
  nueva; PARCHE = corrección). Etiqueta `vX.Y.Z` en el commit desplegado a producción.
- `CHANGELOG.md` en lenguaje de negocio; notas de versión al cliente por correo 48 h antes.
- **Ventana de mantenimiento**: martes y jueves 22:00–23:00 (hora del centro), fuera de cambio de
  turno; urgencias de seguridad, cualquier día con aviso.

**[VERIFICACIÓN]** Primer despliegue a staging en verde y `scripts/healthcheck.sh https://demo-staging.scasystem.mx` sin fallas.

---

## Etapa 5 — Pruebas (≈2–3 semanas)

| Prueba | Cómo | Criterio | Evidencia |
|---|---|---|---|
| Seguridad automatizada | `seguridad.yml` + `zap.yml` contra staging | Sin altos/críticos | Reportes del pipeline |
| **Pentest externo** | Proveedor independiente (OWASP WSTG + API), alcance: staging con datos ficticios | Críticos y altos cerrados y re-probados | Informe firmado |
| SSL Labs | ssllabs.com/ssltest → `piloto.scasystem.mx` | **A+** | Captura |
| Encabezados | securityheaders.com | **A** o **A+** | Captura |
| Carga | `k6 run -e BASE_URL=… tests/carga/sca.k6.js` | 1 000 usuarios, errores < 1 %, p95 API < 800 ms | `--summary-export` |
| Restauración | `runbooks/02_restauracion.md` en staging | RTO ≤ 4 h, RPO ≤ 1 h | Reporte de la prueba |
| Reversión | `deploy.yml` con *reversion* en staging | Servicio vuelve a la imagen anterior sin caída | Log del job |
| Tableta robada | `runbooks/04` en staging | Sesión revocada en < 1 min | Captura de alertas |

---

## Etapa 6 — Piloto en caseta real (≈2–4 semanas)

**[ACCIÓN HUMANA]** Con el cliente piloto:
1. Instala una caseta con `OPERACION_CASETAS.md` (internet primario + LTE, tableta en kiosco, UPS).
2. Capacita a oficiales y supervisores con `docs/MANUAL_CASETA.md` y `docs/MANUAL_ADMIN.md`.
3. Opera en paralelo con el método anterior (bitácora en papel) la primera semana.
4. Reunión semanal: incidencias, tiempos de registro, prueba de corte de internet (sin conexión).

**[VERIFICACIÓN]** Criterios de salida: 2 semanas sin incidentes graves, tiempos de registro
aceptados por el cliente, prueba de corte de internet exitosa, evacuación simulada con reporte PDF.

---

## Etapa 7 — Producción y go-live (≈1 semana)

1. **[ACCIÓN HUMANA]** Completa `CHECKLIST_GO_LIVE.md` (todo en verde o con excepción firmada).
2. **[ACCIÓN HUMANA]** Firmas: contrato SaaS, SLA, encargo de tratamiento (`docs/legal/`) revisados
   por abogado; aviso de privacidad publicado por el cliente en sus casetas.
3. **[AUTOMATIZADO]** Alta del cliente en producción (`runbooks/05`), despliegue aprobado.
4. **[ACCIÓN HUMANA]** Entrega al cliente: URL, primer administrador (contraseña temporal por canal
   separado), resumen de seguridad (`docs/legal/RESUMEN_SEGURIDAD.md`), contactos de soporte.

---

## Etapa 8 — Operación continua (permanente)

- **Mensual:** `runbooks/10_mantenimiento_mensual.md` (parches, revisión de alertas, prueba de
  restauración, revisión de accesos, costos).
- **Renovaciones:** `runbooks/09_calendario_renovaciones.md`.
- **Incidentes:** `runbooks/06`, `07` y `08`.
- **Anual:** pentest externo, revisión de avisos de privacidad y contratos, simulacro de DRP.

### 8.4 Monitoreo y página de estado

**[ACCIÓN HUMANA]** Better Stack (betterstack.com) → *Uptime → Create monitor* por cliente:
`https://<cliente>.scasystem.mx/api/health` cada **1 minuto** desde varias regiones, palabra clave
`ok` si aplica; otro a `/login`. *Status pages → Create* → `status.scasystem.mx` (CNAME que indica
Better Stack en Cloudflare, **sin proxy**). *On-call → Escalation policy*: correo + Teams al
instante, SMS/llamada a los 5 min, segundo nivel a los 15 min.
Alarmas de CloudWatch (CPU > 80 %, memoria > 85 %, conexiones RDS > 80 %, 5xx del ALB > 1 %, tareas
sanas < 2) → tema SNS → `alertas@` y webhook de Teams.

### 8.5 Mesa de ayuda y SLA

**[ACCIÓN HUMANA]** Herramienta de tickets (Freshdesk, Zoho Desk o el portal de Microsoft 365) con
correo `soporte@` y las categorías de severidad del SLA (`docs/legal/SLA.md`): S1 caída total
(respuesta 30 min, 24×7), S2 función crítica degradada (2 h), S3 falla menor (1 día hábil),
S4 consulta (3 días hábiles).
