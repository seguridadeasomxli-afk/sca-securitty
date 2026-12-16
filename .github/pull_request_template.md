## Qué cambia y por qué

<!-- Resumen breve. Liga al hallazgo SEC-xxx o decisión D-xxx / D-Sxx si aplica. -->

## Cómo se probó

- [ ] `npm run typecheck` · `npm run lint` · `npm test`
- [ ] Integración / seguridad / E2E (los corre el CI con `scripts/ci-pruebas.sh`)
- [ ] Probado a mano en: <!-- caseta, monitor, analítica… -->

## Lista de verificación de seguridad (CLAUDE.md › Reglas de seguridad obligatorias)

**Autorización y datos**
- [ ] Acción / ruta nueva con `requirePermission` (o `getCurrentUser`) y filtro por `scopedSiteIds`; lecturas por sitio dentro de `withSiteScope` (D-S10). La matriz `tests/unit/authz-coverage.test.ts` pasa.
- [ ] Ruta pública nueva justificada en `PUBLIC_PATHS` y en la matriz, sin datos detrás (D-S23).
- [ ] Cambio de permisos de un rol → `security/matriz-permisos.json` actualizado a propósito y explicado aquí.
- [ ] Tabla nueva: RLS `site_scope` + `FORCE RLS` si tiene `siteId`; inmutable → trigger + REVOKE (roles.sql y migración).
- [ ] Datos personales nuevos cifrados (`ENCRYPTED_FIELDS`), enmascarados en listas/alertas/logs y cubiertos por retención.

**Entradas, sesión y secretos**
- [ ] Validación Zod en el servidor; sin SQL armado con texto (`$queryRawUnsafe`), sin `dangerouslySetInnerHTML`.
- [ ] Acción sensible con `requireRecentAuth` (D-S19); exportación/lectura de cuerpo con cuotas y límites (D-S21).
- [ ] Sin secretos en el código ni valores por defecto; variable sensible nueva validada en `config-check.ts`; llave nueva con `deriveKey("<propósito>/v1")`.
- [ ] Logs con `log.*` y `requestId`, sin datos personales (D-S22); eventos de seguridad con `raiseSecurityAlert()`.

**Cadena de suministro y despliegue**
- [ ] Dependencia nueva revisada (mantenimiento, licencia, `npm audit` limpio); excepción → VEX + `osv-scanner.toml` con fecha.
- [ ] Imagen nueva fijada por digest; servicio nuevo endurecido y agregado a `scripts/verificar-contenedores.sh` (D-S25).
- [ ] Acción de GitHub nueva fijada por SHA, permisos mínimos, sin `pull_request_target` ni `${{ }}` de datos del PR en `run:`.

**Pruebas y documentación**
- [ ] Corrección de seguridad con prueba de regresión **y** prueba de que el ataque falla (`tests/security/`).
- [ ] `security/REPORTE_HALLAZGOS.md`, `security/DECISIONES_SEGURIDAD.md` (D-Sxx) y `CLAUDE.md` actualizados si aplica.
- [ ] Migración creada con `--create-only` y SQL revisado.

## Riesgos / plan de reversa

<!-- ¿Qué puede romperse en caseta? ¿Cómo se revierte? ¿Requiere variables nuevas o pasos de despliegue? -->
