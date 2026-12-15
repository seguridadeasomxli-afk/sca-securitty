# 00 · Línea base de seguridad — SCA

| Campo | Valor |
|---|---|
| Documento | `security/00_LINEA_BASE.md` |
| Versión | 1.0 |
| Fecha | 2026-12-15 |
| Commit evaluado | `43a96b9` (rama `main`, fin de la Fase 6) |
| Elaboró | Equipo de desarrollo SCA (revisión AppSec asistida) |
| Responsable de aprobación | Responsable de Seguridad de la Información del cliente *(pendiente de designar)* |
| Estado | **Línea base. No se ha modificado código.** |

---

## 1. Alcance y método

**Alcance:**
- Todo el repositorio: código de la aplicación Next.js (`src/`), esquema y migraciones (`prisma/`) y la PWA de caseta (`public/sw.js`, `src/lib/offline`).
- Configuración de cabeceras (`next.config.ts`), `Dockerfile`, `docker-compose.yml`, scripts y documentación.
- La base de datos local con el seed de demo, para las pruebas de integridad de la bitácora.

**Fuera de alcance en esta línea base, por limitación del entorno:**
- Escaneo de la imagen Docker con Trivy: no hay demonio Docker.
- DAST con OWASP ZAP, SSL Labs y securityheaders: no hay un staging público.
- CodeQL: requiere GitHub Actions.

Estos escaneos quedan como etapas del pipeline en la ola 3 (§5).

| Técnica | Herramienta | Resultado / evidencia |
|---|---|---|
| SCA (dependencias) | `npm audit` (npm 10, base de avisos de GitHub) | `EVIDENCIAS/linea-base/npm-audit.json`, `npm-audit-produccion.txt` |
| SCA alterno | OSV-Scanner 2.2.2 | **No ejecutado**: `api.osv.dev` no está permitido en la red de este entorno. Pasa al CI |
| Secretos | Gitleaks 8.28.0 (historial git completo, 51 commits, y árbol de trabajo) | `EVIDENCIAS/linea-base/gitleaks-historial.json` (redactado) |
| SAST | Semgrep 1.189.0 con las reglas comunitarias `semgrep-rules` (JavaScript, TypeScript, Dockerfile, docker-compose). El registro de Semgrep no es accesible desde este entorno | `EVIDENCIAS/linea-base/semgrep.json` |
| Revisión manual | Lectura dirigida por OWASP ASVS 4.0.3 / WSTG: autenticación, sesiones, control de acceso, criptografía, archivos, auditoría, PWA, cabeceras e infraestructura | Este documento |
| Prueba de integridad | psql con el usuario de la aplicación contra `audit_logs`, en transacciones revertidas | `EVIDENCIAS/linea-base/prueba-bitacora-truncate.txt` |

**Severidad.**
- Se usa **CVSS v3.1 base**.
- La columna **Prioridad** (P1–P4) agrega el contexto del negocio: criterios de aceptación de la fase, CTPAT/OEA y LFPDPPP. Por eso un hallazgo Medio por CVSS puede ser P1 si bloquea un criterio de aceptación.
- Los hallazgos que dependen de una mala configuración del despliegue se califican con la configuración **por defecto que entrega el repositorio**.

---

## 2. Resumen ejecutivo

El SCA ya tiene una base sólida: RBAC verificado en el servidor, alcance por sitio, Argon2id, bitácora encadenada por hash, URLs firmadas para las evidencias, validación por *magic bytes*, Zod en todas las entradas y consultas parametrizadas. **No se encontraron inyecciones SQL, XSS ni IDOR explotables** en la revisión.

Las brechas están en tres frentes:
1. **El despliegue por defecto no es seguro:** puertos de BD y Redis publicados con contraseñas conocidas, y la app acepta secretos de ejemplo.
2. **Autenticación y sesiones están por debajo de ASVS L2/L3:** MFA opcional, sesiones JWT sin revocación, política de contraseñas no NIST y enumeración de usuarios.
3. **Faltan controles de integridad a nivel BD, de protección de la tableta y de proceso:** CI/CD de seguridad, respaldos cifrados y fuera de sitio.

| Severidad (CVSS) | Cantidad | IDs |
|---|---|---|
| **Crítica** | 1 | SEC-001 |
| **Alta** | 3 | SEC-002, SEC-004, SEC-007 |
| **Media** | 14 | SEC-003, 005, 006, 008, 009, 010, 012, 013, 018, 019, 020, 021, 022, 027 |
| **Baja** | 7 | SEC-014, 015, 016, 017, 023, 024, 025 |
| **Informativa** | 2 | SEC-011, SEC-026 |
| **Total** | **27** | |

Criterios de aceptación de la fase que **hoy no se cumplen**:
- MFA obligatorio.
- Bitácora no modificable por la app.
- Cifrado de campo.
- Tableta revocable con datos offline cifrados.
- Pipeline con compuertas.
- A+ en cabeceras.
- Restauración automatizada con evidencia.
- Matriz rol × endpoint automatizada.
- Paquete `security/` completo.

---

## 3. Hallazgos

### 3.1 Tabla

| ID | Hallazgo | CVSS v3.1 | Sev. | CWE | Prioridad |
|---|---|---|---|---|---|
| SEC-001 | PostgreSQL y Redis publicados en todas las interfaces, con credenciales por defecto o sin autenticación | 9.8 `AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H` | Crítica | CWE-1188, CWE-306 | P1 |
| SEC-002 | La app arranca con secretos de ejemplo (`AUTH_SECRET`, `ENCRYPTION_KEY` de `.env.example`); `AUTH_SECRET` permite falsificar sesiones | 8.1 `AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H` | Alta | CWE-1392, CWE-798 | P1 |
| SEC-003 | La bitácora es borrable o alterable por el usuario de BD de la app (`TRUNCATE`, `DISABLE TRIGGER`). No hay verificación periódica de la cadena. Registros cerrados y sellos son inmutables solo en la aplicación | 4.4 `AV:N/AC:H/PR:H/UI:N/S:U/C:N/I:H/A:N` | Media | CWE-284, CWE-693 | **P1** (criterio de aceptación, CTPAT) |
| SEC-004 | Dependencias con avisos: 2 Críticas (solo desarrollo: vitest/tinypool) y 11 Altas (next-auth/@auth/core → nodemailer, zod, exceljs → unzipper, prisma CLI, postcss) | 7.5 (peor caso, zod `A:H`) | Alta | CWE-1395 | P1 |
| SEC-005 | Cola offline en IndexedDB **sin cifrar** (incluye foto de INE, foto de la persona y firma en data URL). Sobrevive al cierre de sesión. No hay registro ni revocación de tabletas | 4.6 `AV:P/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N` | Media | CWE-312, CWE-922 | **P1** (criterio de aceptación) |
| SEC-006 | Sesiones JWT sin revocación del servidor: cerrar sesión o cambiar contraseña no invalida un token robado. La expiración de 12 h se renueva con el uso (no es absoluta). Cookie `SameSite=Lax` sin prefijo `__Host-`. No hay panel de sesiones | 5.9 `AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:L/A:N` | Media | CWE-613, CWE-384 | P1 |
| SEC-007 | MFA opcional para todos los roles (incluye Superadministrador). Sin WebAuthn ni códigos de recuperación. El TOTP se puede reutilizar dentro de su ventana. Los TOTP fallidos no cuentan para el bloqueo | 7.4 `AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N` | Alta | CWE-308, CWE-294 | P1 |
| SEC-008 | Política de contraseñas no NIST 800-63B: mínimo 10, reglas de composición, sin verificación contra contraseñas comprometidas | 4.8 `AV:N/AC:H/PR:N/UI:N/S:U/C:L/I:L/A:N` | Media | CWE-521 | P1 |
| SEC-009 | Enumeración de usuarios: «cuenta bloqueada» solo aparece para usuarios existentes, y el tiempo de respuesta difiere porque los usuarios inexistentes no calculan Argon2 | 5.3 `AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N` | Media | CWE-204, CWE-208 | P1 |
| SEC-010 | El límite de intentos es solo por IP+usuario: el *password spraying* desde una IP no tiene límite. El bloqueo fijo a 5 intentos permite bloquear a voluntad cuentas de guardia (DoS en caseta). No hay alerta al administrador | 5.3 `AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L` | Media | CWE-307, CWE-645 | P1 |
| SEC-011 | No hay recuperación de contraseña de autoservicio (solo restablecimiento por el administrador) | — | Info | — | P3 |
| SEC-012 | CSP con `'unsafe-inline'` en `script-src` (sin nonces). Faltan COOP, CORP y COEP. HSTS sin `preload`. `Permissions-Policy` permite cámara en todo el sitio | 4.7 `AV:N/AC:H/PR:N/UI:R/S:C/C:L/I:L/A:N` | Media | CWE-693, CWE-1021 | P2 |
| SEC-013 | Datos personales sensibles (número de identificación, licencia federal, teléfonos) **sin cifrado de campo**. El número de identificación se muestra completo en pantallas que no lo requieren. Los respaldos heredan el texto plano | 4.4 `AV:N/AC:H/PR:H/UI:N/S:U/C:H/I:N/A:N` | Media | CWE-311, CWE-359 | **P1** (criterio de aceptación, LFPDPPP) |
| SEC-014 | Evidencias: sin reencodificación ni eliminación de EXIF/GPS, sin antimalware. La descarga no se audita. Una URL firmada (≤ 5 min) la puede abrir **cualquier** usuario autenticado, sin revalidar su sitio | 3.1 `AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N` | Baja | CWE-212, CWE-639 | P2 |
| SEC-015 | El SSE (`/api/live`) valida permisos solo al conectar: un usuario dado de baja o con rol reducido sigue recibiendo eventos hasta reconectar | 3.1 `AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N` | Baja | CWE-613 | P2 |
| SEC-016 | Bitácoras de servidor no estructuradas, sin ID de correlación. Se registran correos electrónicos y objetos de error completos (posibles datos personales) | 2.3 `AV:L/AC:L/PR:H/UI:N/S:U/C:L/I:N/A:N` | Baja | CWE-532 | P2 |
| SEC-017 | Contenedores: sin sistema de archivos de solo lectura, sin `cap_drop`/`no-new-privileges`, sin `HEALTHCHECK` en el Dockerfile, imágenes base sin fijar por digest, sin escaneo de imagen, SBOM ni firma | — (endurecimiento) | Baja | CWE-250, CWE-1104 | P3 |
| SEC-018 | Respaldos sin cifrar, en el mismo servidor, no inmutables, sin prueba de restauración automatizada. RPO real de 24 h frente a 1 h objetivo | 4.4 `AV:L/AC:L/PR:H/UI:N/S:U/C:H/I:N/A:N` | Media | CWE-311, CWE-693 | P2 |
| SEC-019 | No hay pipeline de seguridad (secretos, SAST, SCA, contenedores, DAST, SBOM), ni Dependabot/Renovate, ni protección de rama ni plantilla de PR con checklist | — (proceso) | Media | CWE-1395 | P2 |
| SEC-020 | BD sin mínimo privilegio: un solo usuario para migraciones y app. En Docker es **superusuario** (`POSTGRES_USER`). Sin RLS por sitio, sin TLS a la BD, sin `pgaudit` | 6.6 `AV:N/AC:H/PR:H/UI:N/S:U/C:H/I:H/A:H` | Media | CWE-250, CWE-269 | P1 |
| SEC-021 | No hay reautenticación para acciones sensibles: liberación remota de sello, cambios de rol o permisos, lista restringida, exportaciones masivas, desactivar 2FA | 6.8 `AV:N/AC:H/PR:N/UI:R/S:U/C:H/I:H/A:N` | Media | CWE-306 | P2 |
| SEC-022 | La sincronización offline acepta horas definidas por el cliente hasta 72 h atrás. Un guardia puede usar `/api/caseta/sync` estando en línea para registrar movimientos con fecha atrasada (encubrimiento). No hay firma de dispositivo | 4.3 `AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:L/A:N` | Media | CWE-345, CWE-841 | P1 (amenaza de negocio) |
| SEC-023 | El gafete de empleado es un código estático impreso (clonable). El QR de cita es aleatorio de 128 bits, de un solo uso y ligado a sitio y horario, pero no va firmado | 2.4 `AV:P/AC:L/PR:N/UI:N/S:U/C:N/I:L/A:N` | Baja | CWE-294 | P3 |
| SEC-024 | `createDecipheriv('aes-256-gcm')` sin `authTagLength`: acepta etiquetas truncadas (Semgrep `gcm-no-tag-length`) | 3.3 `AV:N/AC:H/PR:H/UI:N/S:U/C:L/I:L/A:N` | Baja | CWE-310 | P3 |
| SEC-025 | Reutilización de llave: `AUTH_SECRET` firma el JWT, las URLs de evidencias y el token de tareas. Sin procedimiento de rotación. `.env.example` trae un valor de `ENCRYPTION_KEY` utilizable | — | Baja | CWE-323 | P2 |
| SEC-026 | Faltan: SSO (OIDC/SAML), aviso de inicio de sesión desde un dispositivo nuevo, `/.well-known/security.txt` y política de divulgación | — | Info | — | P3 |
| SEC-027 | Sin límites por usuario en búsquedas, exportaciones (hasta 20 000 renglones) y subidas. Límite global de Server Actions de 10 MB. DoS posible en caseta en horas pico | 4.3 `AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:N/A:L` | Media | CWE-770 | P2 |

### 3.2 Detalle y evidencia de los hallazgos Críticos, Altos y P1

**SEC-001 · Servicios de datos expuestos (Crítica).**
- `docker-compose.yml` publica `5432:5432` y `6379:6379` en `0.0.0.0`. PostgreSQL usa `sca`/`sca` y Redis no tiene contraseña.
- Docker inserta sus propias reglas de iptables, así que **un firewall como `ufw` no protege esos puertos**.
- El README pide quitarlos en producción, pero el archivo que se despliega los publica por defecto.
- Impacto: lectura y escritura total de la BD (datos personales, bitácora) y manipulación de Redis (candados, colas).
- Corrección: archivo de producción separado con red interna sin puertos publicados, contraseñas obligatorias desde secretos y `requirepass` en Redis. El archivo de desarrollo solo enlaza a `127.0.0.1`.

**SEC-002 · Secretos de ejemplo aceptados (Alta).**
- No hay validación al arranque. Si se despliega con `.env.example`, `AUTH_SECRET` es público y **cualquiera puede firmar un JWT de Superadministrador**.
- Corrección: validación al arranque que niega valores conocidos o débiles en producción (longitud, entropía, lista negra) y vaciar los valores del ejemplo.

**SEC-003 · Bitácora alterable desde el usuario de la app (Media, P1).** Evidencia en `prueba-bitacora-truncate.txt`:
- El trigger detiene `DELETE` y `UPDATE` por fila.
- Pero `TRUNCATE audit_logs` y `ALTER TABLE … DISABLE TRIGGER` **sí funcionan** con el usuario `sca`, porque es dueño de la tabla.

Corrección:
- Rol de migraciones (dueño) separado del rol de la app (solo `INSERT`/`SELECT` en `audit_logs`, sin `TRUNCATE`).
- Trigger de sentencia para `TRUNCATE`.
- Triggers de inmutabilidad para registros cerrados y sellos (solo se permiten las columnas de enmienda mediante una función autorizada).
- Tarea programada de verificación de la cadena con alerta crítica.
- Exportación firmada de la bitácora.

**SEC-004 · Dependencias (Alta).** Análisis de alcanzabilidad preliminar (se formalizará en `REPORTE_HALLAZGOS.md` con VEX):

| Paquete | Aviso | ¿Alcanzable en el SCA? |
|---|---|---|
| vitest / tinypool (Crítica) | RCE / lectura de archivos en el ejecutor de pruebas | No en producción (dependencias de desarrollo). Se actualiza igual |
| nodemailer ≤ 10.1.3 | Opción `raw` evade `disableFileAccess` | No usamos `raw`. Actualizar a 10.x (mayor) |
| zod < 4.6.6 | Agotamiento de memoria con colecciones restringidas muy grandes | Parcial: los formularios limitan tamaño de cuerpo (10 MB). Requiere migrar a zod 4 (mayor) |
| exceljs → unzipper / archiver / uuid | Zip Slip al **extraer a disco** | No extraemos a disco (`xlsx.load` en memoria). Sin versión corregida de exceljs: evaluar reemplazo o `overrides` |
| prisma → @prisma/config (effect, deepmerge-ts) | ReDoS / desbordamiento de pila | Solo CLI de migraciones. Actualizar a Prisma 7 (mayor) |
| next → postcss | XSS en el *stringify* de CSS | Tiempo de compilación. Next 16 (mayor) |
| next-auth → @auth/core → nodemailer | Ídem nodemailer | No usamos el proveedor de correo de Auth.js |

**SEC-005 · Datos offline en la tableta (Media, P1).**
- Si la tableta se pierde con registros pendientes, quedan legibles en IndexedDB fotos de INE, firmas y nombres, sin cifrar y aunque se cierre la sesión.
- No hay forma de invalidar una tableta robada.
- Corrección:
  - Cifrado AES-GCM con una llave no extraíble (WebCrypto) envuelta por una llave del servidor ligada a sesión y dispositivo.
  - Registro y aprobación de dispositivos.
  - Revocación remota que invalida sesiones y rechaza la cola.
  - Borrado tras N horas sin sincronizar.

**SEC-006 · Sesiones (Media, P1).**
- La revocación por usuario desactivado ya existe (se recarga el usuario en cada petición).
- Falta una tabla de sesiones del servidor (ID de sesión en el JWT, verificado en cada petición) para cierre real, «cerrar todas», invalidación al cambiar contraseña, expiración absoluta de 12 h y cookies `__Host-` con `SameSite=Strict`.

**SEC-007 · MFA (Alta).** MFA obligatorio para Superadministrador, Responsable de Seguridad, Supervisor y Auditor, con:
- TOTP con protección anti-reutilización.
- WebAuthn/passkeys.
- Códigos de recuperación hasheados.
- Inscripción forzada en el primer inicio de sesión.
- Guardias: dispositivo de caseta registrado + PIN (ver decisión D-S01).

**SEC-013 · Cifrado de campo (Media, P1).**
- Cifrado por sobre (AES-256-GCM, llave de datos por registro envuelta por una llave maestra externa) para `idNumber`, licencia federal y teléfonos.
- Búsqueda por HMAC determinista de coincidencia exacta.
- Enmascaramiento (últimos 4) en listas.
- Script de migración en sitio.

**SEC-020 / SEC-022.** Ver §5; se resuelven con roles de BD y RLS, y con sincronización firmada por dispositivo, revisión obligatoria del supervisor para capturas con más de 15 min de desfase y prohibición de sincronizar en línea cuando no hubo corte.

### 3.3 Hallazgos de herramientas descartados (falsos positivos)

| Herramienta | Hallazgo | Motivo |
|---|---|---|
| Gitleaks | `tests/unit/access-rules.test.ts` (2) | Tokens ficticios de prueba |
| Gitleaks | `.env.example` `ENCRYPTION_KEY` | Valor de ejemplo, **pero** se trata en SEC-002/SEC-025 |
| Gitleaks (árbol) | `.next/`, `.env` locales | No versionados (`.gitignore`, `.dockerignore`) |
| Semgrep | `detect-redos` en `mail.ts:46` | Expresión lineal sin cuantificadores anidados; la entrada son direcciones de correo de la configuración |
| Semgrep | `html-in-template-string` (`visits/service.ts`, `dashboard-view.tsx`) | Correo: valores escapados con `escapeHtml`. Tooltip de ECharts: solo números y constantes |
| Semgrep | `unsafe-formatstring` (3) | `console.*` con prefijos constantes; sin formato controlado por el usuario |
| Semgrep | `javascript-confirm`, `useless-ternary`, i18n (594 INFO) | Estilo, sin impacto de seguridad |
| Revisión | `Prisma.raw` (5 usos en analítica) | Solo alias y columnas constantes o valores de lista blanca (`gran ∈ {day,week,month}`); los valores de usuario van parametrizados |

### 3.4 Controles existentes verificados (fortalezas)

| Control | Implementación | Referencia |
|---|---|---|
| Autorización en el servidor por permiso y alcance de sitio | `requirePermission`, `scopedSiteIds`, `canAccessSite`; las páginas `[id]` revisadas filtran por sitio | D-007 |
| Usuario recargado de la BD en cada petición (baja inmediata) | `getCurrentUser` → `loadUser` | D-007 |
| Argon2id (m=19 MiB, t=2, p=1, parámetros OWASP) | `src/lib/auth/password.ts` | — |
| Bloqueo por intentos y bitácora de inicios fallidos | `auth.ts` | D-008 |
| Bitácora encadenada SHA-256 con trigger anti UPDATE/DELETE y verificación manual | `audit.ts`, migración `audit_immutable` | D-006 |
| Enmiendas con segregación de funciones | `amendments.ts` | D-051 |
| Evidencias: *magic bytes*, 8 MB, nombre aleatorio, SHA-256, URL HMAC de 5 min | `storage.ts` | D-023 |
| Validación Zod en el servidor; consultas Prisma parametrizadas; sin `dangerouslySetInnerHTML` ni `$queryRawUnsafe` | todo `src/` | — |
| CSRF: origen verificado en Server Actions (Next) y en `/api/caseta/sync` | `csrf.ts` | D-052 |
| QR de cita: 128 bits, un solo uso, ligado a sitio y ventana horaria | `access/queries.ts` | — |
| Retención automática, ARCO y aviso de privacidad versionado por registro | `privacy/` | D-049, D-050 |
| `X-Powered-By` desactivado, `frame-ancestors 'none'`, `nosniff`, HSTS | `next.config.ts` | — |
| Contenedor de la app como usuario no root, multi-etapa | `Dockerfile` | — |
| Sin secretos reales en el historial git (Gitleaks) | — | — |

---

## 4. Brechas por sección del requerimiento

| § | Tema | Estado actual | Hallazgos |
|---|---|---|---|
| 1 | Marcos y matriz | No existe matriz | (entregable) |
| 2 | Modelo de amenazas | No existe | (entregable) |
| 3 | Autenticación | Parcial | 007, 008, 009, 010, 011, 026 |
| 4 | Sesiones | Parcial | 006, 015, 021 |
| 5 | Autorización / multi-sitio | **Bueno** en la app; falta RLS y matriz automatizada | 014, 020 |
| 6 | Validación / inyección | **Bueno**; falta límite por usuario y escape de fórmulas | 027 |
| 7 | Archivos / evidencias | Parcial | 014 |
| 8 | Criptografía / secretos | Parcial | 002, 013, 023, 024, 025 |
| 9 | Integridad y auditoría | Parcial (cadena sí, inmutabilidad en BD no) | 003, 022 |
| 10 | PWA / dispositivos | Insuficiente | 005, 022 |
| 11 | API / cabeceras / perímetro | Parcial | 012, 027 |
| 12 | Infraestructura / cadena de suministro | Insuficiente | 001, 004, 017, 020 |
| 13 | DevSecOps | No existe | 019 |
| 14 | Monitoreo / respuesta | Parcial (alertas operativas, sin alertas de seguridad) | 016 |
| 15 | Continuidad | Parcial (respaldo diario probado una vez) | 018 |
| 16 | Privacidad | **Bueno** (retención, ARCO); falta cifrado y enmascaramiento | 013 |
| 17 | Pruebas de seguridad | No hay suite `tests/security/` | (entregable) |

---

## 5. Plan de remediación priorizado

Cada corrección lleva una prueba de regresión y una prueba de seguridad que demuestre que el ataque ya no funciona. Los commits llevan el formato `security: SEC-0xx …`.

### Ola 1 — Críticas, Altas y P1 (bloquean la aceptación)
| # | Trabajo | Cierra |
|---|---|---|
| 1.1 | `docker-compose.prod.yml` con red interna, sin puertos de BD ni Redis, contraseñas desde secretos, `requirepass`; el compose de desarrollo enlaza a `127.0.0.1` | SEC-001 |
| 1.2 | Validación de configuración al arranque (falla en producción con secretos de ejemplo o débiles); llaves separadas por propósito (HKDF); `.env.example` sin valores | SEC-002, SEC-025 |
| 1.3 | Roles de BD `sca_owner` (migraciones), `sca_app` (mínimo privilegio) y `sca_readonly`; `audit_logs` solo `INSERT`/`SELECT` más trigger de `TRUNCATE`; triggers de inmutabilidad de registros cerrados y sellos; RLS por sitio como segunda capa; tarea de verificación de la cadena y exportación firmada | SEC-003, SEC-020 |
| 1.4 | Autenticación: NIST (12+, sin composición, lista local de comprometidas y HIBP *k-anonymity* opcional); mensajes y tiempos uniformes; límites por IP, por usuario y globales con retraso exponencial y alerta | SEC-008, 009, 010 |
| 1.5 | MFA obligatorio por rol: TOTP anti-reutilización, WebAuthn/passkeys, códigos de recuperación, inscripción forzada; guardias con dispositivo registrado + PIN | SEC-007 |
| 1.6 | Sesiones en el servidor (tabla `sessions`, `sid` en el JWT, revocación, «cerrar todas», cambio de contraseña, absoluta de 12 h, `__Host-` + `SameSite=Strict`, panel); revalidación periódica del SSE | SEC-006, SEC-015 |
| 1.7 | Dispositivos de caseta: registro y aprobación, revocación remota; cola offline cifrada (WebCrypto), purga por cierre, expiración o N horas; sincronización firmada por dispositivo, sin sincronizar en línea, revisión de capturas con desfase | SEC-005, SEC-022 |
| 1.8 | Cifrado de campo por sobre + HMAC para búsqueda + enmascaramiento + migración de datos | SEC-013 |
| 1.9 | Actualización de dependencias (nodemailer 10, vitest 3→5, Prisma 7, zod 4, Next 16) o mitigación documentada con VEX; `npm audit` sin Altas ni Críticas | SEC-004 |

### Ola 2 — Medias de aplicación
| # | Trabajo | Cierra |
|---|---|---|
| 2.1 | CSP con nonces (sin `unsafe-inline`), COOP, CORP, HSTS preload, `Permissions-Policy` por ruta | SEC-012 |
| 2.2 | Reautenticación (contraseña o MFA reciente) para acciones sensibles | SEC-021 |
| 2.3 | Evidencias: reencodificación y eliminación de EXIF, ClamAV opcional, auditoría de descargas, URL ligada a usuario y sitio, marca de agua en documentos de identidad | SEC-014 |
| 2.4 | Límites por usuario y endpoint (búsqueda, exportaciones, subidas), límites de cuerpo por ruta, tiempo máximo de consulta | SEC-027 |
| 2.5 | Bitácoras JSON con ID de correlación y enmascaramiento automático; alertas de seguridad (fallos de inicio de sesión, cruces de sitio negados, exportaciones masivas, cadena rota, picos de 401/403/500) | SEC-016 |
| 2.6 | Recuperación de contraseña con token de un solo uso (15 min) e invalidación de sesiones; aviso de nuevo dispositivo; preparación OIDC/SAML (Entra ID); `security.txt` | SEC-011, SEC-026 |
| 2.7 | `authTagLength` en GCM; QR de cita firmado; gafete con verificación en línea | SEC-023, SEC-024 |

### Ola 3 — Infraestructura, continuidad y DevSecOps
| # | Trabajo | Cierra |
|---|---|---|
| 3.1 | Dockerfile endurecido (digest, `HEALTHCHECK`, solo lectura, `cap_drop`, `no-new-privileges`) | SEC-017 |
| 3.2 | Respaldos cifrados (age/GPG), copia fuera de sitio inmutable (S3 Object Lock o equivalente), RPO de 1 h (WAL o dumps horarios), restauración automatizada mensual con evidencia | SEC-018 |
| 3.3 | GitHub Actions: Gitleaks, Semgrep, CodeQL, OSV/npm audit, eslint-plugin-security, pruebas y matriz de autorización, Trivy, SBOM CycloneDX, Cosign, ZAP baseline/nocturno; Dependabot; plantilla de PR; guía de protección de rama | SEC-019 |

### Ola 4 — Pruebas y paquete de evidencias
- `tests/security/`: matriz rol × endpoint × sitio (generada desde el registro de rutas y permisos), IDOR, escalamiento, CSRF, fuerza bruta, fijación de sesión, reutilización de QR, horas manipuladas, archivos maliciosos, enumeración, liberación de sello sin autorización, alteración de bitácora.
- Pentest interno WSTG y los documentos del §18 del requerimiento: matrices (`.md` y `.xlsx`), modelo de amenazas STRIDE/LINDDUN, arquitectura, permisos generados desde el código, inventario de datos, evaluación de impacto de privacidad, políticas, planes de respuesta a incidentes y DRP, gestión de vulnerabilidades, guía de hardening, alcance del pentest, cuestionario SIG Lite/CAIQ, SBOM y evidencias.
- `CLAUDE.md` › «Reglas de seguridad obligatorias».

**Lo que no puede cerrarse solo con código** y requiere infraestructura del cliente (se entregará configurado y documentado, con la evidencia pendiente de su ejecución en staging):
- A+ en SSL Labs (certificado y dominio reales).
- ZAP contra staging.
- Trivy y firma de la imagen en el registro.
- Copia fuera de sitio.
- Protección de rama en GitHub (requiere permisos de administrador del repositorio).
- WAF/DDoS.
- MDM de tabletas.

---

## 6. Decisiones pendientes con impacto operativo

Se documentarán en `DECISIONES_SEGURIDAD.md` una vez confirmadas.

| ID | Decisión | Propuesta |
|---|---|---|
| D-S01 | Segundo factor de los guardias | Tableta registrada y aprobada por el supervisor + PIN personal de 6 dígitos (sin teléfono personal en caseta). TOTP opcional |
| D-S02 | Inactividad y expiración absoluta | Caseta 15 min / admin 30 min / absoluta 12 h (coincide con el turno) |
| D-S03 | Horas capturadas sin conexión | Se conservan con tope de 72 h, solo desde un dispositivo registrado tras un corte real, y con revisión obligatoria del supervisor si el desfase supera 15 min |
| D-S04 | Actualizaciones mayores de dependencias (Next 16, Prisma 7, zod 4) | Ejecutarlas en esta fase con pruebas completas; si alguna rompe funcionalidad, mitigación documentada con VEX y fecha de cierre |
| D-S05 | Antimalware (ClamAV, ~1 GB de RAM) | Servicio opcional en el compose de producción; si está ausente, la reencodificación de imágenes neutraliza el contenido |
| D-S06 | Búsqueda por número de identificación tras cifrarlo | Solo coincidencia exacta (HMAC); la búsqueda parcial queda por nombre |
