# Infraestructura como código (Terraform)

Guía de uso para el integrador. Contexto y decisiones: `docs/despliegue/ARQUITECTURA.md` (D-055);
pasos de negocio: `docs/despliegue/01_GUIA_PASO_A_PASO.md` etapa 4.

Probado con **Terraform 1.14** (compatible con OpenTofu 1.10+). Proveedores: `hashicorp/aws ~> 6`,
`hashicorp/random ~> 3`, `cloudflare/cloudflare ~> 5`.

## Estructura
| Carpeta | Qué crea |
|---|---|
| `bootstrap/` | Bucket del **estado remoto** (cifrado KMS, versionado, solo TLS). Se aplica una vez por cuenta con estado local |
| `environments/produccion/` | Bóveda de respaldos (cuenta aparte), zona Cloudflare y ambiente de producción con las celdas de clientes |
| `environments/staging/` | Ambiente de pruebas (una AZ, sin NAT, sin protección contra borrado) |
| `modules/red` | VPC en 2 AZ, subredes públicas/privadas/datos, endpoint S3, flow logs de rechazos |
| `modules/plataforma` | Clúster ECS, ALB (solo IP de Cloudflare, TLS 1.3), RDS PostgreSQL 16 Multi-AZ, ECR |
| `modules/celda` | **Un cliente**: llave KMS, secretos, Valkey, bucket de evidencias, roles IAM, tareas (app, migrar, bootstrap, respaldo), servicio con reversión automática |
| `modules/ambiente` | Une red + plataforma + celdas + certificado ACM + SES + rol de despliegue OIDC de GitHub + parámetro SSM de configuración |
| `modules/respaldos` | Bóveda S3 Object Lock en modo **COMPLIANCE** (cuenta separada) |
| `modules/cloudflare-zona` | DNSSEC, CAA, DMARC, TLS-RPT, WAF administrado, límite de intentos, encabezado secreto de origen |
| `modules/vm-cliente` | Opción económica: una VM EC2 Ubuntu 24.04 endurecida (se termina de configurar con `infra/ansible`) |

## Requisitos previos
- Cuentas AWS (organización, producción, staging, respaldos) con IAM Identity Center
  (`docs/despliegue/01_GUIA_PASO_A_PASO.md` etapa 1). Sesión con `aws sso login --profile …`.
- Zona creada en Cloudflare y token con permisos *Zone:Edit, DNS:Edit, Zone WAF:Edit, Zone
  Settings:Edit, Transform Rules:Edit* **solo** sobre esa zona.
- **Secretos por variables de entorno** (nunca en archivos del repo):
  ```bash
  export CLOUDFLARE_API_TOKEN=…            # 1Password › Operación › terraform-zona
  export TF_VAR_secreto_origen=…           # 1Password › Operación › origen (openssl rand -hex 32)
  ```

## Orden de aplicación
1. **Estado remoto** (una vez por cuenta, con el perfil de esa cuenta):
   ```bash
   cd infra/terraform/bootstrap
   terraform init && terraform apply -var nombre=sca-prod
   ```
   Anota `bucket_estado` y `kms_estado` en `environments/<entorno>/backend.hcl` (copia del `.example`).
   El estado de `bootstrap` es local: guárdalo cifrado en 1Password (no contiene secretos).
2. **Producción:**
   ```bash
   cd infra/terraform/environments/produccion
   cp terraform.tfvars.example terraform.tfvars      # llena dominio, zona, cuentas, imágenes, clientes
   terraform init -backend-config=backend.hcl
   terraform plan -out tfplan                        # revisa: nada se destruye sin querer
   terraform apply tfplan
   ```
   El estado usa **bloqueo nativo de S3** (`use_lockfile = true`) y cifrado (`encrypt = true`); no
   hace falta DynamoDB.
3. **Alta de datos por cliente:** `infra/scripts/alta-cliente.sh` (base de datos, roles, secretos) y
   la tarea `bootstrap` (primer administrador). Ver `docs/despliegue/runbooks/05_alta_cliente.md`.
4. **Staging:** igual que producción en su carpeta; usa `bucket_respaldos` y `kms_respaldos_arn`
   (salidas de producción) para respaldar en la misma bóveda con otro prefijo.
5. **Despliegues de versión:** no se hacen con Terraform sino con `.github/workflows/deploy.yml`
   (`infra/scripts/ci-desplegar.sh`); por eso los servicios ignoran cambios de `task_definition`.

## Archivo de bloqueo de proveedores
`.terraform.lock.hcl` no se versiona todavía. Al preparar el primer despliegue, genéralo para
todas las plataformas del equipo y **súbelo** al repositorio:
```bash
terraform providers lock -platform=windows_amd64 -platform=linux_amd64 -platform=darwin_arm64
```

## Pruebas (sin tocar AWS ni Cloudflare: proveedores simulados)
```bash
cd infra/terraform/modules/celda       && terraform init -backend=false && terraform test
cd infra/terraform/environments/produccion && terraform init -backend=false && terraform test
cd infra/terraform/environments/staging    && terraform init -backend=false && terraform test
terraform fmt -check -recursive infra/terraform
```
Verifican, entre otras cosas, que cada cliente tenga base de datos propia, Valkey cifrado, que la
tarea de la app **no** reciba la URL del dueño de la base de datos y que se rechacen nombres de
cliente reservados.

## Opción económica (una VM por cliente)
Ejemplo de raíz mínima (crea `environments/vm-<cliente>/main.tf` con su propio backend):
```hcl
module "vm" {
  source            = "../../modules/vm-cliente"
  nombre            = "sca-acme"
  vpc_id            = "vpc-…"
  subred_id         = "subnet-…"          # pública
  llave_ssh_publica = file("~/.ssh/sca-admin.pub")
  cloudflare_ipv4   = ["173.245.48.0/20", "…"]   # https://www.cloudflare.com/ips-v4
}
```
Después: `infra/ansible/README.md`.

## Reglas
- Nada de secretos en `*.tfvars` versionados (`.gitignore` excluye `*.auto.tfvars`, `secretos*.tfvars`,
  estados y planes). Los secretos de la app se escriben en Secrets Manager con `alta-cliente.sh` /
  `scripts/rotate-secrets.sh`.
- Todo cambio pasa por `terraform plan` revisado por una segunda persona antes de `apply` en producción.
- Recursos con datos (RDS, buckets, bóveda) tienen protección contra borrado; quitarla es una
  decisión documentada.
