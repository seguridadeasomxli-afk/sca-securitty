# 10 · Mantenimiento mensual

**Cuándo:** primer martes de cada mes, 22:00 (ventana). **Quién:** integrador. **Duración:** 2–3 h.
Registra el resultado en el ticket mensual con evidencias.

## Seguridad y parches
- [ ] Revisar y fusionar PRs de Dependabot (dependencias, acciones, digests de imágenes); `seguridad` en verde.
- [ ] Desplegar la versión resultante a staging → producción (`01`).
- [ ] VM (económica/cliente): actualizaciones automáticas aplicadas (`/var/log/unattended-upgrades/`); reinicio pendiente (`/var/run/reboot-required`) en ventana; índice Lynis sin bajar.
- [ ] RDS: versiones menores pendientes (se aplican solas en la ventana de domingo); revisar avisos de fin de soporte.
- [ ] Revisar hallazgos de Security Hub/GuardDuty, alertas de seguridad de la app y escaneo ECR.

## Respaldos
- [ ] `backup_runs`: respaldos cada hora sin fallas; copia inmutable presente en la bóveda.
- [ ] Resultado de la prueba de restauración automática del mes (OK y RTO).
- [ ] **Trimestral:** restauración manual completa en staging (`02`, sección A o B).

## Accesos
- [ ] Usuarios de la nube (IAM Identity Center), GitHub, Cloudflare, 1Password, Tailscale: quitar a quien ya no debe estar.
- [ ] En cada cliente (con su administrador): usuarios inactivos > 90 días, roles con privilegios, tabletas registradas vs. inventario físico.

## Operación
- [ ] Disponibilidad del mes por cliente (Better Stack) y créditos del SLA si aplica.
- [ ] Capacidad: CPU/memoria de tareas, conexiones y almacenamiento de RDS, crecimiento de buckets.
- [ ] Costos: AWS *Cost Explorer* vs. `COSTOS.md`; anomalías; ¿conviene reserva o Savings Plan?
- [ ] `scripts/healthcheck.sh` contra cada cliente; SSL Labs y securityheaders siguen en A+/A.
- [ ] Renovaciones de los próximos 60 días (`09`).
- [ ] Actualizar `INVENTARIO_SERVICIOS.md` si algo cambió.
