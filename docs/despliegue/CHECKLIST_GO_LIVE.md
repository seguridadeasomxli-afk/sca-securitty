# Checklist de salida a producción (go-live)

> Cada punto se marca con evidencia (captura, enlace al job o archivo en `security/EVIDENCIAS/`).
> Un punto sin cumplir requiere **excepción firmada** por dirección con fecha de cierre.
> Cliente: ____________ · Fecha: ____/____/______ · Responsable: ____________

## Dominio, DNS y TLS
- [ ] Dominio a nombre de In-hse Solutions, renovación automática, bloqueo de transferencia, privacidad WHOIS
- [ ] DNS en Cloudflare con **DNSSEC** activo (dnsviz.net en verde)
- [ ] Registros **CAA** (amazon.com, letsencrypt.org, iodef)
- [ ] **SSL Labs A+** en `<cliente>.<dominio>`
- [ ] **securityheaders.com A o A+**
- [ ] `scripts/healthcheck.sh https://<cliente>.<dominio>` sin fallas (métodos 403/405, TLS 1.1 rechazado)
- [ ] El ALB/servidor rechaza peticiones que no vienen de Cloudflare (prueba directa → 403/timeout)

## Correo
- [ ] SPF, DKIM y DMARC del dominio corporativo y de `notificaciones.` (mail-tester 10/10)
- [ ] DMARC al menos en `quarantine` (plan para `reject`)
- [ ] SES fuera de sandbox; recuperación de contraseña llega a Outlook y Gmail sin ir a spam

## Ambientes e infraestructura
- [ ] Tres ambientes separados (desarrollo local, staging y producción en cuentas AWS distintas)
- [ ] Todos los secretos en Secrets Manager / ansible-vault; ninguno en el repositorio (gitleaks en verde)
- [ ] `terraform plan` sin cambios pendientes en staging y producción (infra reproducible)
- [ ] `terraform test` en verde
- [ ] SCP de región: nada fuera de `mx-central-1`
- [ ] RDS Multi-AZ, cifrada, TLS obligatorio, PITR ≥ 14 días, protección contra borrado

## CI/CD
- [ ] Rama `main` protegida: PR con revisión, checks obligatorios, commits firmados, sin force-push
- [ ] Despliegue a producción exige **aprobación** de un segundo administrador
- [ ] Firma Cosign verificada en el despliegue (job en verde)
- [ ] **Reversión probada** en staging (un comando / botón) — fecha: ______

## Respaldos y recuperación
- [ ] Respaldo cada hora cifrado + copia inmutable (Object Lock COMPLIANCE 35 días) en cuenta separada
- [ ] **Restauración probada** completa en staging (RTO ≤ 4 h, RPO ≤ 1 h) — reporte: ______
- [ ] Restauración de un archivo de evidencia probada
- [ ] Llave maestra age y `ENCRYPTION_KEY` resguardadas en dos lugares (verificado por 2 personas)

## Monitoreo y operación
- [ ] Monitores de 1 minuto (app, login, salud) y página `status.<dominio>` pública
- [ ] Alarmas CloudWatch → `alertas@` y Teams; escalamiento a SMS/llamada probado
- [ ] GuardDuty, CloudTrail y Security Hub activos
- [ ] Guardia definida y matriz de escalamiento con teléfonos (runbooks/06)
- [ ] Mesa de ayuda con severidades del SLA

## Seguridad
- [ ] **Pentest externo** realizado; hallazgos críticos y altos **cerrados y re-probados** — informe: ______
- [ ] ZAP baseline y suite de seguridad del repo en verde
- [ ] MFA obligatorio para todos los administradores (app y nube); FIDO2 en cuentas raíz
- [ ] Cuentas de proveedores a nombre de la empresa con 2+ administradores (INVENTARIO_SERVICIOS.md)
- [ ] Plan de respuesta a incidentes y contactos de escalamiento del cliente intercambiados
- [ ] Prueba de carga **k6 a 2× pico** (1 000 usuarios) en staging: errores < 1 %, p95 API < 800 ms

## Legal y comercial
- [ ] Documentos de `docs/legal/` **revisados por abogado**
- [ ] Contrato SaaS, SLA y encargo de tratamiento (DPA) **firmados**
- [ ] Aviso de privacidad del cliente publicado (integral en su sitio, simplificado en cada caseta)
- [ ] Lista de subprocesadores entregada al cliente
- [ ] Facturación (CFDI) configurada para el cliente

## Caseta y piloto
- [ ] **Piloto en una caseta real** completado con criterios de salida (guía, etapa 6)
- [ ] Tabletas enroladas en MDM en modo kiosco; prueba de borrado remoto
- [ ] Internet con respaldo LTE probado (corte del enlace principal sin interrupción)
- [ ] Prueba sin conexión: registros en cola y sincronización al volver
- [ ] Oficiales y supervisores capacitados (lista de asistencia)

Aprobado por: ____________ (Dirección) · ____________ (Integrador) · ____________ (Cliente)
