# 03 · Rotación de secretos

**Quién:** integrador. **Script:** `scripts/rotate-secrets.sh` (genera y escribe directo al gestor
de secretos; nunca muestra valores). Cada rotación reinicia las tareas sin tiempo fuera.

| Secreto | Frecuencia | Comando (AWS) | Efecto en usuarios |
|---|---|---|---|
| Contraseña de BD de la app (`<base>_app`) | 6 meses o salida de personal | `rotate-secrets.sh aws db-app produccion <cliente>` | Ninguno |
| Contraseña del dueño del esquema | 6 meses | `rotate-secrets.sh aws db-owner produccion <cliente>` | Ninguno |
| Contraseña del rol de respaldo | 6 meses | `rotate-secrets.sh aws db-backup produccion <cliente>` | Ninguno |
| `AUTH_SECRET` | 12 meses o sospecha | `rotate-secrets.sh aws auth-secret produccion <cliente>` | Todos vuelven a iniciar sesión |
| Llave SMTP de SES | 12 meses | `rotate-secrets.sh aws ses produccion` y desactivar la llave vieja tras verificar correo | Ninguno |
| Encabezado de origen Cloudflare→ALB | 12 meses | `rotate-secrets.sh aws origen produccion` + `terraform apply` | Segundos de 403 si el orden no se respeta |
| Contraseña administrada de RDS (`sca_admin`) | Automática (AWS) | — | Ninguno |
| Token de Valkey | 12 meses | `terraform apply -replace=module.ambiente.module.celda["<cliente>"].random_password.valkey` | Corte de segundos (límites y candados se reconstruyen) |
| Token API de Cloudflare | 12 meses | Cloudflare → *API Tokens → Roll* → actualizar bóveda | Ninguno |
| Llaves age | Solo si se comprometen | `security/RESPALDOS.md` §1 (nuevas públicas en Terraform) | Ninguno |
| **`ENCRYPTION_KEY`** | **No se rota** salvo compromiso | Procedimiento especial con re-cifrado (`db:encrypt-fields`), ventana planeada | Ninguno si se hace bien |

Requisitos del script: AWS CLI con sesión del ambiente, `jq`, `openssl`, `psql`, y para BD
`RDS_HOST` y `RDS_SECRETO_ADMIN` (salidas de Terraform), desde un equipo con acceso a la VPC
(VPN/SSM) — RDS no es pública.

**Opción económica / servidor del cliente:** `rotate-secrets.sh compose db-app` en el servidor,
después actualiza el valor en `ansible-vault` y corre `ansible-playbook site.yml --tags sca`.

**Salida de una persona con acceso:** el mismo día — quitarla de IAM Identity Center, GitHub,
Cloudflare, 1Password, Tailscale y M365; rotar los secretos de la tabla a los que tuvo acceso;
revisar CloudTrail de sus últimos 30 días.

**[VERIFICACIÓN]** Tras rotar: `scripts/healthcheck.sh` sin fallas, monitor en vivo funcionando,
correo de prueba recibido (SES), registro en `INVENTARIO_SERVICIOS.md` de la fecha de rotación.
