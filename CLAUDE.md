# CLAUDE.md — SCA (Sistema de Vigilancia y Control de Accesos)

## Resumen
Sistema web de producción para vigilancia y control de accesos en instalaciones logísticas
e industriales con múltiples sitios y casetas: registro de personas, vehículos ligeros y
transporte de carga (sellos, inspección CTPAT de 17 puntos, patio), monitor en vivo,
alertas, analítica y auditoría. Requerimiento original: ver `docs/` y el plan por fases abajo.

## Stack
- Next.js 16 (App Router, Server Actions; `src/proxy.ts` en lugar de middleware) + TypeScript estricto
- Tailwind CSS 3 + componentes estilo shadcn/ui (`src/components/ui`) + lucide-react
- Identidad SCA by IN-HSE Solutions (D-063): tokens HSL en `src/app/globals.css`, Poppins local (`@fontsource/poppins`),
  logotipos en `public/brand/` (`<BrandLogo>`), encabezado de PDF con `drawPdfBrandHeader()` (`src/lib/pdf/brand.ts`)
- PostgreSQL 16 + Prisma 7 (`prisma/schema.prisma`, `prisma.config.ts`, adaptador `pg` en `src/lib/prisma-adapter.ts`)
- Auth.js v5 (credenciales + TOTP/passkeys), Argon2id, sesiones del servidor (`user_sessions`, id en el JWT); lógica de login en `src/lib/auth/login.ts`
- Zod (cliente y servidor), date-fns + @date-fns/tz
- Redis (rate limit, candados del programador, cola BullMQ de reportes)
- Tiempo real: PostgreSQL LISTEN/NOTIFY (`pg`) + SSE; PDF con pdfkit; Excel con exceljs; gráficas Apache ECharts
- Evidencias en disco local o S3 (`src/lib/storage.ts`, URLs firmadas, D-023)
- nodemailer (SMTP opcional), qrcode, @zxing/browser (lector QR/código de barras con cámara)
- Vitest 5 (unitarias), Playwright (E2E, fase 6)

## Comandos
| Acción | Comando |
|---|---|
| Infra local (postgres, redis) | `docker compose up -d postgres redis` |
| Stack completo en Docker | `docker compose up --build` |
| Desarrollo | `npm run dev` (http://localhost:3000) |
| Migrar (dev) | `npm run db:migrate` |
| Migrar (prod) | `npm run db:deploy` |
| Seed demo (90 días) | `npm run db:seed` |
| Código 2FA de los usuarios demo | `npm run demo:codigo` |
| Reiniciar BD + seed | `npm run db:reset` |
| Pruebas unitarias | `npm test` |
| Pruebas de integración (requiere BD con seed) | `npm run test:integration` |
| Pruebas E2E (Playwright, build de prod + BD con seed; limpia cuotas en Redis al iniciar) | `npm run build && npm run test:e2e` |
| Arranque de producción (roles, catálogos base, 1er admin) | `npm run db:bootstrap` |
| Respaldo / restauración (Docker) | `bash scripts/respaldo.sh` · `bash scripts/restaurar.sh <archivo.dump.age> <llave>` (ver `security/RESPALDOS.md`) |
| Pruebas de seguridad (BD con seed, roles aplicados) | `npm run test:security` |
| Roles de BD en el volumen de dev | `bash scripts/db-roles.sh` |
| Producción (compose endurecido) | `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d` |
| Cifrar en sitio datos personales existentes (idempotente) | `npm run db:encrypt-fields` |
| Verificar contenedores de producción endurecidos (Docker) | `bash scripts/verificar-contenedores.sh` |
| Verificar exportación firmada de bitácora | `node scripts/verificar-bitacora.mjs <archivo.json>` |
| Pruebas como en CI (BD vacía: roles, seed, integración, seguridad; `E2E=1` agrega Playwright) | `PG_SUPERUSER_PASSWORD=… bash scripts/ci-pruebas.sh` |
| Reglas Semgrep propias (prueba + escaneo, Docker) | `docker run --rm -v "$PWD:/src" -w /src semgrep/semgrep:1.188.0 semgrep scan --test --config .semgrep/sca.yml .semgrep/sca.tsx` |
| Regenerar a propósito la matriz rol × permiso | `UPDATE_AUTHZ_MATRIX=1 npx vitest run tests/unit/authz-coverage.test.ts` |
| Regenerar documentos de seguridad (permisos, rutas, inventario, `MATRICES.xlsx`; BD migrada) | `npx tsx scripts/documentos-seguridad.ts` |
| Pruebas de Terraform (proveedores simulados) | `cd infra/terraform/modules/celda && terraform init -backend=false && terraform test` (igual en `environments/produccion` y `staging`) |
| Ansible (sintaxis y lint) | `cd infra/ansible && ansible-playbook -i inventario/ejemplo.yml site.yml --syntax-check && ansible-lint --profile production` |
| Verificación externa de un despliegue | `bash scripts/healthcheck.sh https://<cliente>.<dominio>` |
| Rotar secretos (AWS o compose) | `bash scripts/rotate-secrets.sh` (ver `docs/despliegue/runbooks/03_rotacion_secretos.md`) |
| Prueba de carga k6 | `k6 run tests/carga/sca.k6.js` (ver `tests/carga/README.md`) |
| Calculadora de costos (tablas de `COSTOS.md`) | `python3 infra/costos/calcular.py` |
| Tipos / lint | `npm run typecheck` · `npm run lint` |
| Build | `npm run build` |

## Estructura
```
prisma/            schema.prisma, migrations/, seed/ (generador determinístico), bootstrap.ts (producción)
src/app/           rutas App Router
  (auth)/login     inicio de sesión
  (app)/           área autenticada (layout con navegación por permisos)
    admin/         usuarios, roles y permisos, auditoría, configuración, privacidad/ (ARCO, retención)
    caseta/        pantalla de caseta (tableta): entrada, salida, dentro ahora, búsqueda/escaneo
      vehiculo/    entrada y salida de vehículos ligeros
      utilitario/  salida y regreso de utilitarios (km, combustible)
      carga/       entrada de carga, unidad (andén), salida con validación de sellos
      patio/       inventario de remolques en patio (drop & hook)
      pension/     caseta del patio pensión (fuera de planta): llegada con sellos, inventario, llamadas, salida (D-064)
      pendientes/  cola sin conexión del dispositivo (reintentar / descartar)
    embarques/     monitor de embarques: pensión, planta, andenes; llamar/cambiar/cancelar llamadas a andén
    visitas/       citas pre-registradas con QR (anfitriones, recepción)
    registros/     consulta de registros (personas, vehículos, carga, utilitarios) con evidencias;
                   [id]/ enmiendas de registros cerrados (amendments.tsx)
    notificaciones/ avisos al anfitrión (llegada de visitante)
    monitor/       monitor en vivo y evacuacion/ (pase de lista, PDF)
    alertas/       lista, detalle, atender/resolver, liberación remota
    caseta/novedades, caseta/turno  bitácora del turno y entrega firmada
    catalogos/     motor genérico de catálogos ([catalog]/...)
    analitica/     dashboard (ECharts), detalle/ (drill-down) y reportes/ (programados)
    perfil/        contraseña y 2FA
  api/             route handlers (auth, evidencias firmadas, exportaciones)
    live/          SSE (cambios por sitio) · monitor/ snapshot · tareas/[job] programador
    evacuacion/[id]/pdf  reporte PDF
    analitica/exportar · analitica/detalle  Excel/PDF del dashboard y del listado
    caseta/sync    sincronización idempotente de la cola sin conexión · privacidad/[id] exportación ARCO
src/lib/           dominio y utilidades de servidor
  auth/            config Auth.js (edge-safe y node), sesión, inactividad
  rbac/            permisos, roles por defecto, guardas (requirePermission)
  catalogs/        definiciones declarativas + acciones genéricas
  access/          reglas puras (rules.ts), esquemas Zod, servicio de entrada/salida, consultas
  vehicles/        reglas de vehículos/sellos/inspección (rules.ts), vehículos ligeros y utilitarios
  cargo/           esquemas, servicio de carga (entrada, andén, salida, patio) y consultas
  pension/         patio pensión (service), llamadas a andén (dock-calls), monitor de embarques (shipping), consultas
  visits/          pre-registro, QR, envío al visitante
  realtime/        notify (pg_notify en la transacción) y bus (LISTEN + reparto)
  alerts/          atención/resolución/liberación remota, sweeps (alertas por tiempo) y despacho
  monitor/         alcance de sitios y snapshot del monitor
  muster/          evacuación (servicio, consulta, PDF)
  shift/           reglas de turno (puras), resumen y entrega, novedades
  analytics/       filtros (puros), SQL por zona del sitio, dashboard, detalle, exportación,
                   reportes programados (BullMQ: report-queue.ts)
  offline/         reglas puras (rules.ts) y cola IndexedDB del cliente (queue.ts)
  privacy/         retención automática (retention.ts) y ARCO (arco.ts)
  csrf.ts          verificación de origen para route handlers POST
  storage.ts       evidencias (local|s3), validación por bytes, URL firmada, purga
  mail.ts          correo en segundo plano (sin SMTP_HOST solo registra en log)
  audit.ts         bitácora encadenada (hash)
  time.ts          conversión UTC ↔ zona del sitio
src/components/    ui/ (shadcn-style), app/ y caseta/ (cámara, firma, lector QR, buscador,
                   sellos, inspección de 17 puntos, autorización de supervisor)
tests/unit/        Vitest (unitarias)
tests/integration/ Vitest contra la BD (auditoría, índices, seed, entrada/salida, vehículos y carga, analítica,
                   sin conexión, privacidad, enmiendas)
tests/e2e/         Playwright (caseta, carga/monitor, evacuación, sin conexión, analítica, matriz de autorización, ataques, WSTG)
public/            sw.js (service worker), offline.html, icons/ (PWA); manifest en src/app/manifest.ts
scripts/           iniciar-demo.sh, respaldo*.sh, restaurar.sh, ci-pruebas.sh, verificar-contenedores.sh
.github/           workflows (seguridad, codeql, zap), dependabot.yml, CODEOWNERS, plantilla de PR
.semgrep/ .zap/    reglas propias de Semgrep (+ casos de prueba) y reglas de ZAP baseline
docs/              ERD, DECISIONES, MANUAL_CASETA, MANUAL_ADMIN, openapi.yaml
  despliegue/      guía de puesta en producción, arquitectura (D-055), costos, inventario, checklist, runbooks/
  legal/           plantillas legales (avisos de privacidad, contrato SaaS, SLA, DPA, subencargados) — revisión de abogado
infra/             terraform/ (bootstrap, environments/, modules/ celda por cliente), ansible/ (servidor único),
                   scripts/ (desplegar, alta-cliente, ci-desplegar), costos/calcular.py
tests/carga/       k6
```

## Reglas de seguridad obligatorias
Fase de seguridad: `security/` (línea base, hallazgos SEC-xxx, decisiones D-Sxx, evidencias).
- **BD:** la app usa `sca_app` (`DATABASE_URL`); migraciones, seed y bootstrap usan el dueño
  (`MIGRATE_DATABASE_URL`) vía `scripts/db-owner.mjs`. Nunca dar a `sca_app` DDL, `TRUNCATE`,
  `BYPASSRLS` ni `UPDATE/DELETE` en `audit_logs`. Tabla nueva inmutable → trigger
  `sca_immutable_row` + REVOKE en `prisma/sql/roles.sql` y en la migración.
- **RLS:** tabla nueva con `siteId` y datos operativos → política `site_scope` + `FORCE RLS`.
  `evidences` también tiene RLS (SEC-030). Consultas de lectura por sitio (listados, detalle, analítica, exportaciones) van dentro de
  `withSiteScope(scopedSiteIds(user), …)` además del filtro de la aplicación (D-S10).
- **Registros cerrados:** el trigger `access_records_guard` solo permite confirmación del
  anfitrión, anonimización y enmiendas aprobadas (fijar `sca.amendment_id` en la tx).
- **Secretos:** nunca valores por defecto ni en el repo; toda variable nueva sensible se valida
  en `src/lib/config-check.ts`. Cada uso criptográfico nuevo deriva su llave con
  `deriveKey("<propósito>/v1")` (`src/lib/keys.ts`); no reutilizar `AUTH_SECRET`.
- **Autenticación:** contraseñas nuevas pasan por `checkNewPassword()`; todo flujo que
  verifique credenciales usa mensaje genérico, `burnPasswordCheck()` si la cuenta no existe y
  contadores de `src/lib/auth/throttle.ts`. IP del cliente: `clientIpFromHeaders()`.
- **MFA (D-S13):** páginas con `requirePagePermission`, acciones/APIs con `requirePermission`
  o `getCurrentUser` (devuelven nada si falta inscribir el segundo factor). `getSessionUser` y
  `requireSessionUser` solo para la inscripción y la propia cuenta. TOTP siempre con
  `consumeTotp()` (anti-repetición), nunca `verifyTotp` para autenticar.
- **Sesiones (D-S14):** nunca confiar solo en el JWT; `getSessionUser` valida `user_sessions`.
  Todo cambio de contraseña, rol, baja o factores llama a `revokeUserSessions()`. Un flujo
  largo (SSE) debe revalidar con `validateSession()` periódicamente.
- **Tabletas de caseta (D-S15):** los oficiales (GUARD) solo entran desde una tableta
  registrada (reto firmado ECDSA, `src/lib/auth/devices.ts`); el PIN solo vale con tableta.
  `/api/caseta/sync` exige sesión con `deviceId` y petición firmada; hora de captura retrasada
  solo dentro de un corte (`device_outages`). La cola IndexedDB guarda resumen y payload
  cifrados: nunca agregar datos personales en campos en claro de `StoredItem`. Prueba E2E con
  oficial → `login()` ya registra la tableta con el supervisor del sitio.
- **Datos personales cifrados (D-S16):** identificación, licencia federal y teléfonos se
  cifran por sobre vía la extensión de Prisma (`src/lib/security/field-encryption.ts`). Campo
  sensible nuevo → agregarlo a `ENCRYPTED_FIELDS` (+ columna `…Hash` si se busca) y a `TARGETS`
  de `field-migration.ts`. Nunca leerlos ni filtrarlos con `$queryRaw`/SQL; búsqueda solo
  exacta (índice ciego). En listas y en `details` de alertas usar `maskTail()`; nunca copiar
  el valor completo a JSON, alertas, auditoría ni logs.
  Campos personalizados con dato personal (`personalData`) se cifran con `encryptField("custom:<clave>")`, no se
  buscan y se ponen en `null` al anonimizar (D-058).
- **Dependencias (D-S17):** `npm audit --audit-level=high` debe salir limpio; transitiva
  vulnerable sin arreglo del padre → `overrides` en `package.json`; aviso no explotable →
  declaración en `security/vex/sca.openvex.json` con justificación y fecha de revisión.
  `new PrismaClient` siempre con `{ adapter: pgAdapter() }`; duplicados con
  `uniqueViolationTarget()` (Prisma 7 ya no da `meta.target`).
- **CSP (D-S18):** nunca `<script>` en línea ni `dangerouslySetInnerHTML` con scripts; si un
  componente necesita script en línea, pasarle el nonce (`headers().get("x-nonce")`). Encabezados
  por ruta en `src/proxy.ts` (`permissionsPolicy`); fijos en `next.config.ts`.
- **Reautenticación (D-S19):** acción sensible nueva (privilegios, datos personales masivos,
  liberaciones, configuración, exportaciones) → `await requireRecentAuth(user)` tras el permiso
  en Server Actions, `recentAuthRedirect(user, req)` en route handlers. Si la acción atrapa
  errores, no tragarse `redirect()` (`failure()` ya usa `unstable_rethrow`).
- **Evidencias (D-S20):** solo por `storeEvidence()` (reencodifica, quita EXIF, antivirus
  opcional, guarda `siteId`). URL siempre con `evidenceUrl(id, user.id)` o `latestEvidenceUrls`
  (firma para el usuario de la petición); nunca servir bytes de evidencias por otra ruta.
- **Límites (D-S21):** acción de caseta nueva → `requireWithQuota(permiso, "search"|"write")`;
  route handler nuevo que exporte → `quotaResponse(user.id, "export")`; que lea cuerpo →
  `readBodyLimited()` y su límite en `bodyLimitFor()` (`src/lib/security/limits-core.ts`).
- **Bitácora (D-S22):** en el servidor nunca `console.*`: `log.info/warn/error("area.evento",
  { requestId: await currentRequestId(), … })` (`src/lib/log.ts`); no pasar objetos de petición
  ni datos personales a propósito (el enmascarado es la red, no el plan). Al negar por sitio una
  entidad que existe usar `siteAllowed()`; 401/403 de API con `denied()`.
- **Recuperación y equipos (D-S23):** tokens de un solo uso se guardan como HMAC con llave
  propia, caducan y se consumen atómicamente; respuesta siempre genérica. Restablecer nunca
  quita el segundo factor. Ruta pública nueva → `PUBLIC_PATHS` en `src/proxy.ts`, y nada con
  datos detrás.
- **Códigos QR (D-S24):** QR que se presente en caseta va firmado (`src/lib/security/signed-codes.ts`)
  y se verifica en línea; empleados por código solo con `resolveEmployeeCode()` y citas
  escaneadas con su firma (`findVisitByToken(…, sig)`). Nunca buscar `badgeCode` directo.
- **CI y cadena de suministro (D-S27):** ruta de API o Server Action nueva → guarda
  (`requirePermission`/`getCurrentUser`…) o entrada justificada en `PUBLIC_ROUTES`/`PUBLIC_ACTIONS` de
  `tests/unit/authz-coverage.test.ts`; cambio de permisos de un rol → regenerar
  `security/matriz-permisos.json` y explicarlo en el PR. Acción de GitHub nueva fijada por SHA de commit,
  `permissions` mínimos, checkout con `persist-credentials: false`, nunca `pull_request_target` ni
  `${{ github.event.* }}` en `run:`. Excepción de vulnerabilidad → VEX + `osv-scanner.toml` con
  `ignoreUntil` ≤ 6 meses. Nada de `.gitleaksignore` para secretos reales (rotar: `security/PROTECCION_RAMAS.md` §6).
  Página nueva con `[id]` → agregar su entidad en `ENTITY` de `tests/e2e/matriz-autorizacion.spec.ts` (D-S28).
  Cambio de permisos, rutas, esquema, cifrado o RLS → `npx tsx scripts/documentos-seguridad.ts` (D-S30; lo exige
  `tests/security/documentos.test.ts`).
  Regla de CLAUDE.md que pueda verificarse estáticamente → agregarla a `.semgrep/sca.yml` con su caso en `.semgrep/sca.tsx`.
- **Comparaciones de secretos/tokens:** `timingSafeEqual`. AES-GCM siempre con
  `authTagLength: 16`.
- **Eventos de seguridad** (cadena rota, fuerza bruta, cambios de privilegio, exportación
  masiva, dispositivo revocado): `raiseSecurityAlert()` (`src/lib/security/alerts.ts`).
- **IDOR (D-S29):** operación nueva que reciba un id → caso en `tests/security/idor.test.ts` con usuario del permiso
  correcto pero de otro sitio (o no dueño) que verifique error **y** BD sin cambios.
- **Cada corrección** lleva prueba de regresión y prueba de que el ataque falla
  (`tests/security/`); commit `security: SEC-xxx …`; actualizar `security/REPORTE_HALLAZGOS.md`.
- Producción solo con `docker-compose.prod.yml`: sin puertos de BD/Redis publicados. El borde (Caddy) solo deja
  pasar GET, HEAD y POST (SEC-031): ruta nueva con otro método → abrirlo en `deploy/Caddyfile`.
- **Contenedores (D-S25):** imagen nueva o actualizada → fijada por digest. La app es distroless
  (sin shell): nada de `sh -c` ni `exec app <comando>`; usar `docker cp` o el servicio `tools`.
  Servicio nuevo en el compose de producción → `read_only`, `cap_drop: [ALL]`,
  `no-new-privileges`, `pids_limit`, `logging: *logging`, y agregarlo a
  `scripts/verificar-contenedores.sh`.
- **Despliegue (D-055):** cada cliente tiene su propia base de datos y roles `<bd>_app`, `<bd>_readonly`,
  `<bd>_backup`, `<bd>_owner`. Migración nueva que otorgue o revoque privilegios → usar `sca_role('app'|'readonly'|'backup')`
  (no el nombre fijo `sca_app`) y aplicarlo también en `prisma/sql/roles.sql`. La tarea de la app en ECS nunca recibe
  `MIGRATE_DATABASE_URL` (migra la tarea `migrar`, `SCA_MIGRATE_ONLY=true`); lo verifica `modules/celda/tests`.
  Nada de secretos en Terraform/Ansible versionados: Secrets Manager, `ansible-vault` o variables `TF_VAR_*`.
  Variables nuevas: `S3_FORCE_PATH_STYLE`, `SCA_MIGRATE_ONLY`, `BACKUP_RESTORE_IDENTITY`, `BACKUP_PG_DUMP_ROW_SECURITY`, `SCA_TOOLS_IMAGE`.
- **Respaldos (D-S26):** el contenedor `backup` usa `sca_backup` (lee todo, no escribe datos);
  tabla nueva → nada que hacer (lo cubre `pg_read_all_data`), pero si guarda datos personales
  revisar `runRetention()`: los respaldos remotos duran 35 días. Nunca poner llaves privadas
  age en `.env`; `backup_runs` solo lo escribe el respaldo.

## Convenciones
- **Idioma:** UI en español (México); código, tablas, variables y commits en inglés.
- **Fechas:** se guardan en UTC (`timestamptz`); se muestran con `formatSiteDateTime(date, site.timezone)`.
  Nunca usar `toLocaleString()` sin zona.
- **Autorización:** toda Server Action / route handler inicia con `requirePermission('x.y')`
  y filtra por `scopedSiteIds(user)`. El proxy (`src/proxy.ts`, antes middleware) solo verifica sesión.
- **Auditoría:** toda creación/edición/baja/exportación llama a `writeAudit()` en la misma
  transacción cuando sea posible.
- **Eliminación:** solo lógica (`deletedAt`). Los registros cerrados no se editan: se enmiendan.
- **Validación:** esquemas Zod compartidos en `src/lib/validation`; el servidor re-valida siempre.
- **Idempotencia:** los registros de caseta llevan `clientId` (UUID del dispositivo).
- **Marca (D-063):** colores siempre por tokens (`bg-primary`, `text-muted-foreground`…) o `brand.*` de Tailwind, nunca hex
  sueltos en componentes; no poner texto blanco sobre Verde Acceso (no cumple AA); el degradado solo en isotipo/íconos;
  logotipos siempre por `<BrandLogo>` (tamaños `sm`/`md`/`lg`; nunca el isologo del kit en `<img>` a tamaño de interfaz: su respaldo queda ilegible). Fuentes nuevas: locales, sin CDN.
- Decisiones ante ambigüedad → `docs/DECISIONES.md` (D-xxx).
- Commits pequeños por funcionalidad, mensaje en inglés en imperativo.

## Usuarios demo (seed)
Contraseña para todos: `Demo2026!` — ver README para la lista completa. Superadmin, seguridad,
supervisores y auditor piden TOTP (secreto en `prisma/seed/demo-credentials.ts`;
`npm run demo:codigo`). En pruebas: `demoTotp()` (integración y E2E) reinicia la anti-repetición.
`superadmin`, `seguridad`, `supervisor.mxl`, `guardia.mxl1`, `anfitrion.mxl`, `auditor`, `embarques.mxl` (TOTP;
Monitor de embarques). Patio pensión de Mexicali: Caseta 4 con `guardia.mxl10–12`.
Oficiales: primero un supervisor registra la tableta (Administración → Tabletas de caseta);
después entran con contraseña o PIN `582047` (`DEMO_GUARD_PIN`).

## Plan por fases
1. **Fase 1 – Base** ✅ proyecto, Docker, Prisma, autenticación (+2FA), RBAC, sitios,
   casetas, zonas, andenes, usuarios, catálogos, bitácora de auditoría, seed de demo
   (4 sitios, 2–3 casetas por sitio, 90 días de datos).
2. **Fase 2 – Caseta personas** ✅ entrada/salida de empleados, visitantes, contratistas y
   proveedores; gafetes; fotos; pre-registro con QR; lista restringida.
3. **Fase 3 – Vehículos y carga** ✅ vehículos ligeros, utilitarios, tractos y remolques,
   sellos, inspección de 17 puntos, inventario de patio.
4. **Fase 4 – Tiempo real** ✅ monitor en vivo (SSE), alertas (atención, aviso, liberación
   remota), reporte de evacuación con pase de lista y PDF, novedades y entrega de turno.
5. **Fase 5 – Analítica** ✅ dashboard, drill-down, exportaciones, reportes programados.
6. **Fase 6 – Endurecimiento** ✅ PWA offline con sincronización idempotente, retención y ARCO,
   enmiendas con doble control, CSRF en sync, E2E en repo, OpenAPI, respaldos, despliegue y manuales.

## Estado actual / pendientes conocidos
- Las 6 fases están completas; fase de seguridad ola 1 y ola 2 terminadas (2.1 CSP, 2.2 reautenticación, 2.3 evidencias, 2.4 límites, 2.5 bitácora, 2.6 recuperación y equipos nuevos, 2.7 QR y gafetes firmados);
  ola 3 terminada (3.1 contenedores, 3.2 respaldos, 3.3 CI de seguridad en GitHub Actions);
  ola 4 terminada (4.1 matriz dinámica D-S28, 4.2 pruebas de ataque D-S29, 4.3 paquete documental y pentest WSTG D-S30):
  333 unitarias (incluye matriz de autorización y cadena de suministro), 67 de integración, 196 de seguridad
  y 48 recorridos E2E (Playwright: matriz rol × ruta × sitio, ataques CSRF/fijación/enumeración y pentest WSTG).
  Paquete documental §18 en `security/docs/` (índice en `security/docs/README.md`).
- Patio pensión y Monitor de embarques (D-064) terminados (P1–P5): `docs/PATIO_PENSION.md`.
- Puesta en producción (D-055): guía en `docs/despliegue/`, IaC en `infra/`, pipeline `.github/workflows/deploy.yml`
  (se activa con la variable de repositorio `DESPLIEGUE_ACTIVO=true`). Pendiente: revisión legal de `docs/legal/`,
  integrar Sentry, compra de dominio y cuentas (etapas 1–3 de la guía).
- Configuración de módulos (docs/CONFIGURACION_MODULOS.md, D-056 a D-062): toda operación de caseta valida su acción con
  `assertCheckpointActions`/`assertSiteActions` (`src/lib/modules/guards.ts`; lo verifica `tests/unit/modules-guard-coverage.test.ts`);
  las páginas de caseta usan `casetaContext()` (`src/app/(app)/caseta/config.ts`) para ocultar lo desactivado y `<ModuleOff>` en la ruta directa.
  El layout de caseta monta `ConfigLive` (SSE `CONFIG` → repintado; copia en IndexedDB `sca-config` para la cola sin conexión).
  Etapas C1–C8 terminadas: administración en `/admin/modulos` (matriz, plantillas, historial con reversión, doble aprobación
  `config.dualApproval`, reporte), catálogos con orden/alcance/disponibilidad por caseta (`catalog_restrictions`) y Excel,
  constructor `/admin/catalogos-personalizados` (`config.build`, solo superadministrador) con catálogos de sistema para los enums
  de clasificación, y campos personalizados `/admin/campos-personalizados` (D-058). Manual: `docs/MANUAL_CONFIGURACION.md`
  (capturas con `CAPTURAS=1 npx playwright test tests/e2e/manual-capturas.spec.ts`). Rendimiento: `tests/integration/config-performance.test.ts` (< 100 ms).
- **Nada configurable fijo en código (D-057, D-060, D-061):** módulo o acción nueva de caseta → registrarla en
  `src/lib/modules/registry.ts` y validarla con `assertCheckpointActions`/`assertSiteActions` (y ocultarla con `casetaContext()`);
  lista de clasificación nueva → catálogo (tabla tipada con `sortOrder`/`siteId` o catálogo de sistema en
  `src/lib/custom-catalogs/system.ts`), nunca un arreglo fijo en un formulario; valores ofrecidos en caseta → `availableValues()`
  y en el servidor `assertValueAvailable()`. Solo los enums de comportamiento y de estado se quedan en código.
- **Campos personalizados (D-058):** formulario de registro nuevo → aceptar `customFields` (`customFieldsInput`), validar con
  `validateCustomFields()` dentro del servicio (lenient en sync), guardar `customFields`/`customFieldsVersion`, mostrar con
  `<CustomFieldsCard>`. Nunca leer ni filtrar valores personales por SQL; anonimización con `anonymizeCustomFields()`.
- Sin conexión (D-048, D-S15): solo personas se encolan, cifradas, y solo desde tabletas registradas. Si agregas un campo a una entrada/salida de
  personas, debe viajar en el payload y aceptarse en `/api/caseta/sync`. Si cambias páginas de
  caseta o assets, sube `VERSION` en `public/sw.js`. El SW solo se registra en producción.
- Retención/ARCO (D-049, D-050): nunca modificar `audit_logs`; nuevas evidencias de personas
  externas deben entrar en `runRetention()` si tienen plazo.
- Enmiendas (D-051): campos permitidos en `src/lib/access/amendment-rules.ts`.
- Producción: `db:bootstrap` (no `db:seed`); respaldos con el servicio `backup` (D-053).
- Analítica: todo SQL agregado pasa por `where()` de `src/lib/analytics/sql.ts` (alcance, zona
  del sitio, filtros que no aplican se ignoran: D-043 a D-045). El drill-down usa las mismas
  condiciones; si agregas un indicador, agrega su parámetro de drill-down.
- Reportes programados: `/api/tareas/reportes` + BullMQ (D-047); corren con los permisos
  vigentes del creador. `loadUser()` (`src/lib/auth/load-user.ts`) carga usuarios fuera de una
  petición.
- Tiempo real: no publicar a mano; `writeAudit()` ya emite `pg_notify` (D-035). Para cambios
  sin auditoría usar `notifyLive(tx, …)`. El bus debe conocer el tipo de entidad para
  resolver su sitio (`src/lib/realtime/bus.ts`).
- Programador interno en `src/instrumentation.ts` (D-036); `SCA_SCHEDULER=off` lo apaga.
- **Patio pensión (D-064, `docs/PATIO_PENSION.md`):** la pensión no crea `AccessRecord` (fuera del pase de lista); sus sellos van
  en `pension_seals` y se comparan en la entrada de carga con `dockCallId` (nunca prellenar sellos). Estado de llamadas:
  PENDING → NOTIFIED → EN_ROUTE → ATTENDED/CANCELLED; un solo cambio de estado por transacción con auditoría. Tiempos de alerta
  globales (`dockCalls.notifyMinutes`/`entryMinutes`). El rol Embarques nunca ve nombre ni licencia del chofer.
- Sellos y bloqueo de salida: ver D-030 a D-033. Al guardia nunca se le muestran los números
  de sello esperados.
- Migraciones: usar `--create-only` y revisar el SQL; hay índices parciales y triggers
  creados a mano (D-021, D-028, D-029) que Prisma no conoce.
- Las fechas solo-día se guardan a las 12:00 UTC (D-018).
- Reglas de caseta: lógica pura en `src/lib/access/rules.ts` (probada en unitarias); todo
  efecto (BD, alertas, auditoría, evidencias) en `service.ts` dentro de una transacción.
- Las Server Actions de caseta no llaman `revalidatePath`: la sesión refresca su cookie en
  cada petición y eso ya re-renderiza la ruta; los formularios conservan su estado de
  éxito (ver `salida/[id]/exit-form.tsx`).
- Las pruebas de integración escriben en la BD de demo; correr `npm run db:seed` después.
- La autorización de excepciones de personas sigue siendo presencial (D-025); la liberación
  de sellos/inspección ya puede ser remota (D-037). El horario del oficial no se valida (D-041).
