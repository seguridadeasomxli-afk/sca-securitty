# Políticas de seguridad de la información de SCA

Versión 1.0 · 2026-12-16 · Aprobación: dirección de la empresa operadora (pendiente de firma).
Revisión anual o ante un incidente mayor. Cada política indica el control técnico que la hace
cumplir; donde la política la cumple el sistema por sí mismo no depende de la buena voluntad.

## 1. Control de acceso
1. Mínimo privilegio por rol; el catálogo de permisos vive en código (`src/lib/rbac/permissions.ts`)
   y la matriz vigente en `security/docs/generados/PERMISOS.md`. Cambios de permisos de un rol
   pasan por PR con revisión de seguridad (CODEOWNERS, `security/matriz-permisos.json`).
2. Alcance por sitio: cada usuario opera solo los sitios asignados; los roles organizacionales
   (SUPERADMIN, AUDITOR) son excepción y se otorgan por escrito.
3. Altas, bajas y cambios de rol los hace un administrador; toda baja o cambio de rol cierra las
   sesiones del usuario en el acto (automático, D-S14).
4. Revisión trimestral de cuentas y roles (Administración → Usuarios); cuentas sin uso en 90 días
   se dan de baja.
5. Los oficiales solo operan desde tabletas registradas por un supervisor del sitio (D-S15).

## 2. Autenticación
1. Contraseñas de mínimo 12 caracteres, sin composición forzada, contra lista de comprometidas
   (NIST SP 800-63B, `checkNewPassword()`); sin caducidad periódica, cambio obligatorio ante sospecha.
2. Segundo factor obligatorio (TOTP o passkey) para todos los roles salvo oficial (tableta + PIN)
   y anfitrión (opcional) — política en código, no editable desde la interfaz (`mfa-policy.ts`).
3. Sesión: 30 min de inactividad por omisión, 12 h absolutas; reautenticación de 15 min para
   acciones sensibles (privilegios, exportaciones masivas, liberaciones, configuración).
4. Prohibido compartir cuentas; cada acción queda a nombre de su usuario en la bitácora.

## 3. Clasificación y manejo de datos
| Nivel | Ejemplos | Manejo |
|---|---|---|
| Restringido | identificaciones, licencias, fotos de identificación, llaves, respaldos | cifrado en reposo, acceso auditado, nunca por correo ni USB sin cifrar |
| Confidencial | registros de acceso, sellos, analítica, bitácora | solo usuarios con permiso y alcance de sitio |
| Interno | catálogos, manuales | personal autorizado |
| Público | `security.txt`, política de divulgación | — |

Exportaciones: solo con permiso, con cuota, auditadas y con alerta `MASS_EXPORT`. Los archivos
exportados se guardan en equipos de la empresa y se borran al terminar su uso.

## 4. Criptografía y gestión de llaves
1. Algoritmos permitidos: AES-256-GCM (etiqueta de 16 bytes), HMAC-SHA-256, HKDF, Argon2id,
   ECDSA P-256, Ed25519, X25519/age; TLS 1.2+.
2. Cada uso deriva su llave con `deriveKey("<propósito>/v1")`; nunca reutilizar `AUTH_SECRET`.
3. Secretos solo en `.env.prod` del servidor (600) o secretos de Docker; nunca en el repositorio
   (Gitleaks bloquea en CI). Si se filtra uno: procedimiento de `security/PROTECCION_RAMAS.md` §6.
4. Rotación: contraseñas de BD/Redis y credenciales S3 anual; `AUTH_SECRET` anual (cierra
   sesiones y anula URLs de evidencias y enlaces de recuperación vigentes); `ENCRYPTION_KEY` solo
   con plan de re-cifrado (raíz de campos cifrados, índices ciegos, PIN, códigos de recuperación,
   QR y gafetes); llave maestra age al salir un custodio.

## 5. Registro y monitoreo
1. Toda creación, edición, baja, exportación y vista de identificación se audita en la misma
   transacción (`writeAudit()`), en bitácora encadenada e inmutable verificada cada hora.
2. Bitácoras técnicas en JSON con `requestId`, sin datos personales (enmascarado automático).
3. Alertas de seguridad (`raiseSecurityAlert()`): cadena rota, fuerza bruta, bloqueo de cuenta,
   acceso cruzado entre sitios, exportación masiva, cambio de privilegios, tableta revocada,
   sincronización tardía, configuración, malware, pico de errores, código falsificado y falla de
   respaldo. Se revisan en Administración → Auditoría a diario (responsable de seguridad).

## 6. Respaldos y continuidad
Respaldo horario cifrado, copia inmutable fuera de sitio por 35 días, prueba de restauración
mensual automática (`security/RESPALDOS.md`, `DRP.md`).

## 7. Desarrollo seguro y cambios
1. Todo cambio entra por PR a `main` con revisión, checks de seguridad en verde (secretos, SAST,
   dependencias, pruebas, contenedores) y plantilla de seguridad (`.github/pull_request_template.md`).
2. Reglas obligatorias para desarrolladores: sección «Reglas de seguridad obligatorias» de `CLAUDE.md`.
3. Producción solo con imágenes firmadas desplegadas por digest (`PROTECCION_RAMAS.md` §5).
4. Datos reales nunca en desarrollo ni en pruebas; el seed es ficticio.

## 8. Gestión de vulnerabilidades
Ver `GESTION_VULNERABILIDADES.md` (plazos por severidad, excepciones con VEX y fecha).

## 9. Respuesta a incidentes
Ver `RESPUESTA_INCIDENTES.md`. Todo empleado reporta de inmediato pérdida de tabletas,
credenciales expuestas o comportamiento anómalo al responsable de seguridad.

## 10. Uso aceptable de tabletas y equipos de caseta
1. La tableta es de uso exclusivo de la caseta registrada; no se instalan otras aplicaciones.
2. Pérdida o robo → el supervisor la revoca en Administración → Tabletas (cierra sesiones y alerta).
3. Bloqueo de pantalla del sistema operativo activo; el navegador no guarda contraseñas.

## 11. Proveedores
Proveedores con acceso a datos (hospedaje, S3, SMTP) firman cláusulas de confidencialidad y
tratamiento de datos (LFPDPPP art. 36); S3 recibe solo respaldos cifrados.

## 12. Cumplimiento
Incumplir estas políticas puede derivar en medidas disciplinarias conforme al reglamento interior.
