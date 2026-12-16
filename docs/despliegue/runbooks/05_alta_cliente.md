# 05 · Alta de un cliente nuevo

**Quién:** integrador + responsable comercial. **Duración:** 1–2 días hábiles (sin contar MDM y casetas).

## 1. Requisitos comerciales y legales
- [ ] Contrato SaaS, SLA y encargo de tratamiento (DPA) firmados (`docs/legal/`).
- [ ] Modelo elegido: principal (AWS), económica (VM) o servidores del cliente.
- [ ] Datos del cliente: razón social, RFC (CFDI), contactos técnico/seguridad/privacidad, sitios,
      casetas, zonas horarias, si usará SSO con Entra ID.
- [ ] Identificador corto (`acme`): 2–21 letras/números/guion, no reservado (`www`, `app`, `api`,
      `staging`, `status`, `files`).

## 2. Infraestructura (opción principal)
1. **[ACCIÓN HUMANA]** Agrega la celda en `infra/terraform/environments/produccion/terraform.tfvars`:
   `acme = { prioridad = 30 }` (prioridad única). PR → revisión → `terraform plan` → `apply`.
   Crea: subdominio `acme.<dominio>`, llave KMS, bucket, Valkey, secretos vacíos, servicios ECS.
2. **[AUTOMATIZADO]** Base, roles y secretos:
   ```bash
   RDS_HOST=… RDS_SECRETO_ADMIN=… BACKUP_RESTORE_IDENTITY="$(grep AGE-SECRET-KEY llave-prueba.txt)" \
     bash infra/scripts/alta-cliente.sh produccion acme admin.acme admin@acme.com
   ```
3. **[AUTOMATIZADO]** Credenciales SMTP: `scripts/rotate-secrets.sh aws ses produccion`.
4. **[AUTOMATIZADO]** Primer despliegue de la celda: `infra/scripts/desplegar.sh produccion --cliente acme --app … --respaldo …`
   (o *Run workflow* en GitHub).
5. **[ACCIÓN HUMANA]** Arranque (primer superadministrador): consola ECS → *Task definitions →
   sca-prod-acme-bootstrap → Run task* (Fargate, subredes privadas, grupos `sca-prod-acme-tareas` y
   `sca-prod-acceso-bd`) → *Container overrides → Environment*: `ADMIN_USERNAME`, `ADMIN_EMAIL`,
   `ADMIN_PASSWORD` (temporal, ≥ 12 caracteres; se cambia en el primer inicio). Revisa en la bitácora
   que terminó con código 0.

**Servidores del cliente / económica:** inventario y vault de Ansible (`infra/ansible`) y
`ansible-playbook site.yml`; arranque con `docker compose … --profile tools run --rm tools npm run db:bootstrap`.

## 3. Configuración en la app (con el cliente)
- [ ] Sitios, casetas, zonas y andenes (*Catálogos*); zona horaria de cada sitio.
- [ ] Usuarios y roles (supervisores con MFA; oficiales con PIN); SSO con Entra ID si aplica (`security/OIDC_ENTRA_ID.md`).
- [ ] Aviso de privacidad del cliente: versión vigente y plazos de retención en *Administración → Privacidad* (texto integral publicado por el cliente).
- [ ] Registro de tabletas por el supervisor de cada sitio (`OPERACION_CASETAS.md`).

## 4. Dominio propio del cliente (opcional)
Si quiere `accesos.cliente.com`: el cliente crea un CNAME a `acme.<dominio>`; se agrega como
*Custom Hostname* en Cloudflare (Cloudflare for SaaS) o se amplía el certificado; se actualiza
`hostname` de la celda (`AUTH_URL`).

## 5. Verificación y entrega
- [ ] `scripts/healthcheck.sh https://acme.<dominio>` sin fallas.
- [ ] Monitor de Better Stack y alarma de CloudWatch del cliente creados.
- [ ] Primer respaldo y copia inmutable visibles (`backup_runs`, bucket de respaldos `sca/produccion/acme/`).
- [ ] Entrega: URL, usuario administrador (contraseña por canal separado), manuales, resumen de
      seguridad, lista de subprocesadores, contactos de soporte y severidades.
- [ ] `INVENTARIO_SERVICIOS.md` y `09_calendario_renovaciones.md` actualizados.
