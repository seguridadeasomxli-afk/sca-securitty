# Reporte de hallazgos — estado de remediación

Fuente de los hallazgos: `security/00_LINEA_BASE.md`. Este archivo se actualiza con cada
commit `security: SEC-xxx`. Estados: **Abierto**, **En curso**, **Corregido** (control +
prueba automatizada + evidencia), **Aceptado** (riesgo documentado en D-Sxx).

| ID | Severidad | Estado | Control / commit | Prueba automatizada |
|---|---|---|---|---|
| SEC-001 | Crítica | Corregido | `docker-compose.prod.yml`: red `data` interna, solo Caddy publica 80/443, Redis con contraseña, Postgres con SCRAM y superusuario separado; compose de desarrollo solo en `127.0.0.1` | `docker compose config` (evidencia), `config-check` exige secretos |
| SEC-002 | Alta | Corregido | `src/lib/config-check.ts` + `instrumentation.ts` (el proceso termina en producción) | `tests/unit/config-check.test.ts` |
| SEC-003 | Media (P1) | Corregido | Triggers de inmutabilidad y `TRUNCATE`, rol `sca_app` sin privilegios, verificación horaria de la cadena, exportación firmada Ed25519 + `scripts/verificar-bitacora.mjs` | `tests/security/db-integrity.test.ts` |
| SEC-004 | Alta | Corregido | Next 16, Prisma 7 (adaptador pg), zod 4, nodemailer 10, vitest 5; overrides de transitivas; VEX `not_affected` para `glob` moderada en exceljs; `npm audit --audit-level=high` limpio (D-S04, D-S17, `security/EVIDENCIAS/ola1/npm-audit-sec004.txt`) | `tests/unit/zod-v4.test.ts`, `tests/unit/db-errors.test.ts`, `tests/integration/unique-violation.test.ts`, suites completas + E2E contra la imagen Docker |
| SEC-005 | Media (P1) | Corregido | Tabletas registradas con llave ECDSA P-256 no extraíble (`src/lib/auth/devices.ts`, Administración → Tabletas de caseta); oficiales solo entran desde su tableta con PIN o contraseña, reto firmado de un solo uso; revocación cierra sesiones y alerta; PIN Argon2id+HMAC con bloqueo a 5 intentos (D-S01, D-S15) | `tests/security/devices.test.ts`, E2E (todos los recorridos de caseta registran la tableta) |
| SEC-006 | Media | Corregido | Sesiones en `user_sessions` con `sid` en el JWT, expiración absoluta 12 h, revocación (salir, contraseña, rol, baja, 2FA, administrador, «cerrar las demás»), panel de sesiones, cookies `__Host-` + `SameSite=Strict` (D-S14) | `tests/security/sessions.test.ts`, `tests/e2e/sesiones.spec.ts` |
| SEC-007 | Alta | Corregido | MFA obligatorio por rol con inscripción forzada; TOTP anti-repetición; passkeys WebAuthn; códigos de recuperación HMAC; TOTP en autorizaciones de caseta (D-S13) | `tests/security/mfa.test.ts`, `tests/e2e/mfa.spec.ts`, `tests/unit/auth.test.ts` |
| SEC-008 | Media | Corregido | Política NIST (`src/lib/validation/password.ts`), lista local + HIBP opcional (`src/lib/auth/password-policy.ts`), NFKC (D-S12) | `tests/unit/password-policy.test.ts`, `tests/unit/identifiers.test.ts` |
| SEC-009 | Media | Corregido | Mensaje genérico y Argon2 ficticio (`src/lib/auth/login.ts`, `burnPasswordCheck`); también en la autorización de supervisor | `tests/security/auth-bruteforce.test.ts` (código y tiempo) |
| SEC-010 | Media | Corregido | Bloqueo progresivo por IP+usuario, usuario e IP con alertas (`src/lib/auth/throttle.ts`); IP desde el proxy de confianza | `tests/unit/throttle.test.ts`, `tests/security/auth-bruteforce.test.ts` |
| SEC-011 | Info | Corregido | Recuperación de contraseña de autoservicio (token HMAC de un uso, 15 min, respuesta genérica, límites por IP y cuenta, revoca sesiones, MFA se conserva); guía OIDC/Entra ID en `security/OIDC_ENTRA_ID.md` (D-S23) | `tests/security/password-reset.test.ts`, `tests/e2e/recuperacion.spec.ts` |
| SEC-012 | Media | Corregido | CSP con nonce por petición sin `unsafe-inline` en scripts (`src/lib/security/csp.ts`, `src/proxy.ts`), COOP/CORP, HSTS preload, Permissions-Policy por ruta (cámara solo en caseta) (D-S18) | `tests/unit/csp.test.ts`, `tests/e2e/encabezados.spec.ts` (script inyectado no se ejecuta) |
| SEC-013 | Media (P1) | Corregido | Cifrado por sobre AES-256-GCM (DEK por valor, KEK `field-kek/v1`) de identificación, licencia federal, teléfonos y acompañantes vía extensión de Prisma; búsqueda exacta por índice ciego HMAC; enmascarado `maskTail` en pantallas y alertas; migración en sitio `db:encrypt-fields` (D-S06, D-S16) | `tests/security/field-encryption.test.ts`, `tests/unit/field-crypto.test.ts`, `tests/integration/access.test.ts` (alerta enmascarada) |
| SEC-014 | Baja | Corregido | Solo imágenes, reencodificadas sin EXIF/GPS ni cargas ocultas (límite de píxeles); ClamAV opcional con falla cerrada y alerta `MALWARE`; URL firmada ligada al usuario; sitio de la evidencia revalidado al servir; vistas auditadas; marca de agua con usuario y fecha en identificaciones (D-S20) | `tests/unit/evidence-hardening.test.ts`, `tests/security/evidence.test.ts` |
| SEC-015 | Baja | Corregido | El SSE revalida sesión, permisos y alcance cada 30 s y cierra con `revoked` | `tests/security/sessions.test.ts` (validación de sesión) |
| SEC-016 | Baja | Corregido | Bitácora JSON con `requestId` (proxy + `X-Request-Id` + referencia en errores), enmascarado automático por clave y por patrón, `onRequestError`; alertas `CROSS_SITE_DENIED` (intentos repetidos sobre otro sitio) y `TRAFFIC_SPIKE` (picos de 401/403/500) (D-S22) | `tests/unit/log.test.ts`, `tests/security/anomalies.test.ts`, `tests/e2e/encabezados.spec.ts`, `security/EVIDENCIAS/ola2/bitacora-json-sec016.txt` |
| SEC-017 | Baja | En curso | `read_only`, `cap_drop: ALL`, `no-new-privileges`, `HEALTHCHECK` (ola 1.1); digest, escaneo, SBOM y firma en ola 2 | — |
| SEC-018 | Media | Abierto | Ola 2 | — |
| SEC-019 | Media | Abierto | Ola 2 | — |
| SEC-020 | Media (P1) | Corregido | Roles `sca_owner`/`sca_app`/`sca_readonly` (`prisma/sql/roles.sql`, `deploy/postgres-init/`), RLS por sitio (`withSiteScope`). TLS a BD y pgaudit: ola 2 | `tests/security/db-integrity.test.ts` |
| SEC-021 | Media | Corregido | Confirmación de identidad de 15 min por sesión (`reauthAt`) con passkey o contraseña + TOTP para roles, usuarios, configuración, ARCO, liberación remota, enmiendas, lista restringida, tabletas, nuevos factores y exportaciones; 6 fallos cierran la sesión con alerta (D-S19) | `tests/security/reauth.test.ts`, `tests/e2e/reautenticacion.spec.ts` |
| SEC-022 | Media | Corregido | Cola sin conexión cifrada AES-GCM con llave no extraíble por usuario+tableta (derivada en servidor, borrada al salir); sync solo desde tableta registrada con petición firmada; hora de captura retrasada solo dentro de un corte real registrado (latido); revisión del supervisor si > 15 min (D-S03, D-S15) | `tests/security/devices.test.ts`, `tests/e2e/sin-conexion.spec.ts` |
| SEC-023 | Baja | Abierto | Ola 3 | — |
| SEC-024 | Baja | Corregido | `authTagLength: 16` en `src/lib/crypto.ts` | `tests/unit/crypto.test.ts` |
| SEC-025 | Baja | Corregido | Llaves HKDF por propósito (`src/lib/keys.ts`); `.env.example` sin secretos | `tests/unit/keys.test.ts` |
| SEC-026 | Info | Corregido | Aviso de inicio de sesión desde equipo nuevo (notificación, correo, auditoría); `security.txt` (RFC 9116) y política de divulgación en `/divulgacion` (D-S23) | `tests/security/password-reset.test.ts`, `tests/unit/security-txt.test.ts`, `tests/e2e/recuperacion.spec.ts` |
| SEC-027 | Media | Corregido | Cuotas por usuario (búsqueda, registros, evidencias, exportaciones con alerta `MASS_EXPORT`, sync por tableta); 413 por tamaño de cuerpo según la ruta en el proxy y lectura con tope; evidencia ≤ 4 MB; `statement_timeout` 30 s e `idle_in_transaction_session_timeout` en la conexión y en el rol `sca_app` (D-S21) | `tests/security/limits.test.ts`, `tests/unit/limits.test.ts`, `tests/e2e/encabezados.spec.ts` (413) |

## Hallazgos adicionales durante la remediación

| ID | Severidad | Estado | Descripción / control | Prueba |
|---|---|---|---|---|
| SEC-028 | Media | Corregido | IDOR / escalamiento: las operaciones de administrador sobre usuarios no verificaban el alcance por sitio y un administrador limitado podía asignar un rol organizacional (`src/lib/users/service.ts`) | `tests/security/sessions.test.ts` › alcance de administradores |
