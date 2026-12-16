# Modelo de amenazas STRIDE y de privacidad LINDDUN

Versión 1.0 · 2026-12-16 · Revisión: trimestral o ante un cambio de arquitectura.
Base: `ARQUITECTURA.md` (componentes y fronteras FC1–FC8). Cada amenaza remite al control y a la
prueba automatizada que lo sostiene; los riesgos aceptados remiten a su decisión D-Sxx.

Escala: Probabilidad (P) e Impacto (I) de 1 a 3; riesgo residual = tras los controles.

## 1. Activos

| Activo | Por qué importa |
|---|---|
| Registros de acceso, carga y sellos | prueba de cumplimiento CTPAT y de cadena de custodia |
| Datos personales (identificación, licencia, teléfono, fotos, firmas) | LFPDPPP; daño a titulares si se filtran |
| Bitácora de auditoría encadenada | evidencia ante incidentes y auditorías |
| Cuentas privilegiadas (superadmin, seguridad, supervisores) | control total o liberación de salidas |
| Tabletas de caseta | punto de captura en sitio, operan sin conexión |
| Respaldos y llaves | recuperación; filtración masiva si se exponen |

## 2. STRIDE por componente

| # | Componente / frontera | Amenaza | P×I | Controles | Prueba | Residual |
|---|---|---|---|---|---|---|
| S1 | Login (FC2) | Suplantación con contraseña robada o rociada | 3×3 | Argon2id, política NIST + lista comprometida, MFA obligatorio por rol, bloqueo progresivo IP/usuario, alertas | `auth-bruteforce.test.ts`, `mfa.test.ts`, `mfa.spec.ts` | Bajo |
| S2 | Tableta (FC3) | Oficial entra desde un equipo no autorizado | 2×3 | tableta registrada ECDSA no extraíble, reto de un solo uso, PIN solo con tableta | `devices.test.ts` | Bajo |
| S3 | QR / gafete (FC8) | QR o gafete falsificado | 2×2 | HMAC con sitio y horario, versión de gafete, alerta `FORGED_CODE` | `signed-codes.test.ts` | Bajo |
| S4 | Sesión (FC2) | Robo o fijación de sesión | 2×3 | sesión de servidor, `__Host-`/HttpOnly/Strict, 12 h absolutas, inactividad, revocación | `sessions.test.ts`, `ataques.spec.ts` | Bajo |
| T1 | BD | Alterar bitácora, registros cerrados o sellos | 2×3 | triggers inmutables, rol sin DDL, cadena hash verificada cada hora, exportación firmada Ed25519 | `db-integrity.test.ts` | Bajo |
| T2 | Sync sin conexión (FC3) | Hora de captura manipulada o registro a nombre de otro | 2×2 | petición firmada, hora solo dentro de un corte registrado, futuro rechazado, revisión > 15 min | `devices.test.ts` | Bajo |
| T3 | Evidencias (FC5) | Archivo malicioso (SVG/HTML, polyglot, bomba) | 2×2 | solo imágenes reencodificadas, límite de píxeles, ClamAV con falla cerrada | `evidence.test.ts`, `evidence-hardening.test.ts` | Bajo |
| T4 | CI/CD (FC7) | Cadena de suministro (acción o dependencia comprometida) | 2×3 | SHA fijados, Dependabot, npm audit + OSV, Trivy, SBOM, Cosign, zizmor | `supply-chain.test.ts`, `seguridad.yml` | Medio (dependencia de terceros) |
| R1 | Operación | Negar una liberación de sello o una enmienda | 2×2 | auditoría en la misma transacción, doble control de enmiendas, reautenticación | `amendments.test.ts`, `reauth.test.ts` | Bajo |
| I1 | Multi-sitio | Usuario de un sitio ve datos de otro (IDOR) | 3×3 | filtro de la app + RLS `FORCE` (incluye evidencias, SEC-030) + matriz dinámica | `idor.test.ts`, `matriz-autorizacion.spec.ts`, `db-integrity.test.ts` | Bajo |
| I2 | Datos personales | Filtración desde BD o respaldo | 2×3 | cifrado por sobre AES-256-GCM, índice ciego, respaldos age, enmascarado en pantallas y bitácoras | `field-encryption.test.ts`, `log.test.ts`, `backups.test.ts` | Bajo |
| I3 | Errores | Trazas o rutas internas en respuestas | 2×1 | errores genéricos con `requestId`, sin `x-powered-by`, sin source maps | `wstg.spec.ts` | Bajo |
| I4 | Catálogos | Tablas con `siteId` sin RLS (empleados, lista restringida, catálogos) | 2×2 | filtro del motor de catálogos, pruebas IDOR | `idor.test.ts` | **Aceptado (D-S30)** |
| D1 | API / caseta | Agotamiento (búsquedas, exportaciones, cuerpos grandes, consultas lentas) | 2×2 | cuotas por usuario, 413, `statement_timeout` 30 s | `limits.test.ts` | Bajo |
| D2 | Conectividad | Caída de red en caseta | 3×2 | PWA con cola cifrada e idempotente | `sin-conexion.spec.ts` | Bajo |
| D3 | Infraestructura | Pérdida del servidor o ransomware | 1×3 | respaldo horario cifrado, S3 Object Lock, prueba mensual de restauración | `backups.test.ts` | Bajo |
| E1 | Autorización | Escalar privilegios (rol, ruta sin guarda, sello sin permiso) | 2×3 | `requirePermission` en toda acción/API (compuerta estática), administrador limitado por sitio, `seal.release` | `authz-coverage.test.ts`, `idor.test.ts`, `sessions.test.ts` | Bajo |
| E2 | Navegador | XSS → acciones con la sesión | 2×3 | React escapa, CSP con nonce sin `unsafe-inline`, regla Semgrep | `encabezados.spec.ts`, `wstg.spec.ts` | Bajo |
| E3 | Navegador | CSRF | 2×3 | `SameSite=Strict`, verificación de origen (Next y `isSameOrigin`) | `ataques.spec.ts`, `csrf.test.ts` | Bajo |

## 3. LINDDUN (privacidad)

| Categoría | Amenaza en SCA | Mitigación | Evidencia |
|---|---|---|---|
| **L**inkability | Cruzar visitas de una persona entre sitios | búsqueda solo exacta por índice ciego; listados limitados al alcance del usuario | `field-encryption.test.ts` |
| **I**dentifiability | Identificar a un visitante desde exportaciones | exportaciones con permiso, cuota, auditoría y alerta `MASS_EXPORT`; enmascarado `maskTail` | `limits.test.ts` |
| **N**on-repudiation (para el titular) | El titular no puede negar una visita aunque sus datos ya no sean necesarios | anonimización por retención (5 años) conservando el hecho operativo | `privacy.test.ts` |
| **D**etectability | Saber que alguien está en la lista restringida | la lista solo se consulta con `blacklist.view`; la coincidencia se resuelve en servidor y genera alerta a supervisión (`RESTRICTED_MATCH`) | `access.test.ts` |
| **D**isclosure | Fotos de identificación vistas de más | marca de agua con usuario y fecha, vista auditada, URL firmada por usuario, RLS (SEC-030), purga a 90 días | `evidence.test.ts` |
| **U**nawareness | El visitante no sabe qué se recaba | aceptación del aviso de privacidad en caseta con su versión (`privacyAcceptedAt`, `privacyNoticeVersion`), versión vigente en Configuración (ver `PIA.md` §5) | `registros/[id]` muestra la aceptación |
| **N**on-compliance | Retención indefinida o sin atender ARCO | `runRetention()` diaria, módulo ARCO con exportación y anonimización | `privacy.test.ts` |

## 4. Riesgos aceptados vigentes

| Riesgo | Decisión | Revisión |
|---|---|---|
| Tablas de catálogo/empleados/lista restringida sin RLS | D-S30 | 2027-03 |
| Política RLS permisiva sin variable de sesión (trabajos del sistema) | D-S10 | 2027-03 |
| Autorización de excepciones de personas presencial | D-025 | anual |
| Llave de prueba de restauración en el servidor | D-S26 | anual |
| GHSA-c6wh-w8c3-cv3g (exceljs → glob) no explotable | VEX, `osv-scanner.toml` hasta 2027-03-31 | 2027-03 |
