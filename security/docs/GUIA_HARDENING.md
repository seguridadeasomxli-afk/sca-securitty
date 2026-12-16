# Guía de hardening (endurecimiento) para producción

Versión 1.0 · 2026-12-16 · Lista de verificación para instalar y auditar un servidor de SCA.
Lo marcado **[auto]** lo comprueba `bash scripts/verificar-contenedores.sh` o `config-check`
al arrancar; el resto lo verifica el administrador y lo registra con fecha.

## 1. Sistema operativo del servidor
- [ ] Distribución con soporte (Ubuntu LTS / Debian estable), actualizaciones de seguridad automáticas (`unattended-upgrades`).
- [ ] SSH solo con llave, `PermitRootLogin no`, `PasswordAuthentication no`, puerto restringido por firewall a IPs de administración.
- [ ] Firewall (ufw/nftables): entrada solo 80/443 (y SSH restringido). Docker publica únicamente el `proxy` **[auto]**.
- [ ] Hora sincronizada (chrony/systemd-timesyncd): la validez de TOTP, firmas y cortes de conexión depende del reloj.
- [ ] Disco cifrado (LUKS) o volumen cifrado del proveedor.
- [ ] Usuarios nominales con sudo; sin cuentas compartidas; auditd o registro de comandos sudo.
- [ ] Docker Engine actualizado; usuarios con acceso al grupo `docker` = administradores (equivale a root).

## 2. Docker y contenedores (D-S25)
- [ ] Solo `docker-compose.prod.yml` con `--env-file .env.prod`.
- [ ] Imágenes por digest y firma verificada con Cosign antes de desplegar (`PROTECCION_RAMAS.md` §5).
- [ ] Todos los servicios: `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `pids_limit`, bitácora rotada **[auto]**.
- [ ] App distroless sin shell, usuario 65532 **[auto]**; el contenedor `app` no tiene secretos de superusuario ni de respaldo **[auto]**.
- [ ] Red `data` interna: Postgres y Redis sin puertos publicados **[auto]**.

## 3. Aplicación
- [ ] `.env.prod` con permisos 600, propiedad del administrador; generado con `openssl rand -base64 32` por secreto.
- [ ] `AUTH_SECRET` ≠ `ENCRYPTION_KEY`, sin valores de ejemplo **[auto: config-check detiene el arranque]**.
- [ ] `DATABASE_URL` con `sca_app` (nunca el dueño) **[auto]**; `REDIS_URL` con contraseña **[auto]**.
- [ ] `SCA_DOMAIN` con certificado válido; HSTS activo (la app lo envía; registrar en hstspreload.org cuando el dominio sea definitivo).
- [ ] `SCA_SECURITY_CONTACT` definido (`security.txt`) y SMTP configurado (avisos de seguridad, recuperación).
- [ ] `SCA_BADGE_REQUIRE_SIGNED=true` cuando todos los gafetes estén reimpresos.
- [ ] Antivirus: servicio `clamav` activo y `CLAMAV_HOST` configurado (la subida falla cerrada si cae).
- [ ] `SCA_DEMO_HINTS` ausente **[auto]**; nunca `db:seed` en producción, solo `db:bootstrap`.
- [ ] Primer administrador cambia su contraseña e inscribe passkey o TOTP; se crean cuentas nominales; se desactiva cualquier cuenta genérica.

## 4. Base de datos
- [ ] Autenticación `scram-sha-256` **[auto: `POSTGRES_INITDB_ARGS`]**.
- [ ] Roles de `prisma/sql/roles.sql` aplicados: `sca_app` sin DDL/TRUNCATE/BYPASSRLS; `sca_backup` solo lectura; `sca_readonly` para consultas.
- [ ] RLS `FORCE` activo en tablas operativas y evidencias (`security/docs/generados/INVENTARIO_DATOS.md`).
- [ ] `statement_timeout` e `idle_in_transaction_session_timeout` en el rol `sca_app`.
- [ ] Contraseñas distintas por rol; superusuario solo para mantenimiento.

## 5. Redis
- [ ] `requirepass` **[auto]**; sin puerto publicado **[auto]**; persistencia AOF en volumen.

## 6. Proxy (Caddy)
- [ ] TLS automático, HTTP→HTTPS; quita `Server`/`Via`; cuerpo ≤ 12 MB; `flush_interval -1` para SSE.
- [ ] Opcional: limitar por IP las rutas de administración si hay VPN corporativa.

## 7. Respaldos (D-S26)
- [ ] Llaves age generadas fuera del servidor; en el servidor solo públicas.
- [ ] Bucket S3 con Object Lock COMPLIANCE 35 días y credenciales solo de escritura.
- [ ] Primera prueba de restauración ejecutada y registrada; alertas de respaldo llegando por correo.

## 8. Tabletas de caseta
- [ ] Navegador actualizado, modo quiosco o perfil dedicado, sin extensiones; bloqueo de pantalla.
- [ ] Registrada por el supervisor del sitio; inventario de tabletas por caseta; PIN no trivial.

## 9. Repositorio y CI (D-S27)
- [ ] Protección de rama y ajustes de `security/PROTECCION_RAMAS.md` aplicados por un administrador de GitHub.

## 10. Verificación periódica
| Qué | Cada |
|---|---|
| `scripts/verificar-contenedores.sh` y revisión de este documento | cada despliegue |
| Revisión de alertas de seguridad | diaria |
| Cuentas, roles, tabletas y sesiones activas | trimestral |
| Actualización de SO y Docker | mensual |
| Simulacro DRP | anual |
