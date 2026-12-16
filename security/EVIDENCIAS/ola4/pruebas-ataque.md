# Ola 4.2 — Inventario de pruebas de ataque

Fecha: 2026-12-16. Cada ataque de la línea base (`security/00_LINEA_BASE.md`, ola 4) tiene al
menos una prueba automatizada que demuestra que **falla**, y la BD queda sin cambios. Todas
corren en CI (`scripts/ci-pruebas.sh`: seguridad con `npm run test:security`, E2E con `E2E=1`).

| Ataque | Prueba (archivo › caso) | Qué se verifica |
|---|---|---|
| Matriz rol × endpoint × sitio | `tests/e2e/matriz-autorizacion.spec.ts` | 810 celdas generadas del código contra la app en marcha (D-S28) |
| IDOR entre sitios (alertas) | `tests/security/idor.test.ts` › no atiende ni resuelve una alerta de otro sitio | supervisor de MXL contra alerta de TIJ: error y alerta intacta |
| IDOR entre sitios (enmiendas, evacuación, salidas, patio, andén, bitácora de turno, catálogos) | `tests/security/idor.test.ts` › 6 casos | cada servicio niega el id ajeno y la BD no cambia; también mover un registro propio a otro sitio |
| IDOR entre usuarios del mismo sitio | `tests/security/idor.test.ts` › anfitrión no cancela visita ajena / no confirma llegada ajena | |
| IDOR de administradores | `tests/security/sessions.test.ts` › administrador limitado a un sitio (SEC-028) | |
| Escalamiento vertical: liberación de sello sin autorización | `tests/security/idor.test.ts` › un oficial no libera una salida bloqueada; supervisor de otro sitio tampoco, aun con identidad recién confirmada | |
| Escalamiento: reautenticación omitida | `tests/security/reauth.test.ts`, `tests/e2e/reautenticacion.spec.ts` | |
| Cobertura de guardas (ruta o acción sin permiso) | `tests/unit/authz-coverage.test.ts` | estática; rol × permiso contra `security/matriz-permisos.json` |
| CSRF en route handlers | `tests/e2e/ataques.spec.ts` › POST con Origin ajeno; `tests/unit/csrf.test.ts` | sync, latido, llave de cola, reto de tableta y opciones WebAuthn → 403 con Origin ajeno o `null` |
| CSRF en Server Actions | `tests/e2e/ataques.spec.ts` › Server Action desde otro origen | Next rechaza («Invalid Server Actions request»); la sesión sigue viva; control positivo: desde el origen propio sí cierra sesión |
| Fijación de sesión | `tests/e2e/ataques.spec.ts` › cookie plantada; `tests/security/sessions.test.ts` | la cookie plantada no autentica y se reemplaza; cada inicio emite un id de sesión nuevo |
| Fuerza bruta (contraseña, TOTP, PIN, spraying, XFF falsificado) | `tests/security/auth-bruteforce.test.ts`, `tests/security/devices.test.ts` › PIN | |
| Reutilización de QR de cita | `tests/integration/access.test.ts` › cita pre-registrada (reuso → `none`); `tests/security/signed-codes.test.ts` | QR sin firma, de otra cita, de otro sitio u horario alterado se rechaza |
| Reutilización de TOTP / reto / enlace | `tests/security/reauth.test.ts`, `devices.test.ts`, `password-reset.test.ts` | |
| Horas manipuladas | `tests/security/devices.test.ts` › retroactivo sin corte, **hora en el futuro**, firma con hora vieja | |
| Suplantación de otro oficial en la sync | `tests/security/devices.test.ts` › registro a nombre de otro usuario | 409 `user` |
| Archivos maliciosos | `tests/security/evidence.test.ts` › PDF con JavaScript, **SVG con script**, HTML disfrazado, EICAR; `tests/unit/evidence-hardening.test.ts` › polyglot, bomba de descompresión, EXIF | |
| Enumeración de ids | `tests/e2e/ataques.spec.ts` › id ajeno = id inexistente (404 idéntico); `matriz-autorizacion.spec.ts` | |
| Enumeración de cuentas | `tests/e2e/ataques.spec.ts` (mismo mensaje en pantalla), `tests/security/auth-bruteforce.test.ts` (mismo código y tiempo) | |
| Alteración de bitácora | `tests/security/db-integrity.test.ts` › no puede vaciar/alterar/borrar ni desactivar triggers; la verificación periódica detecta cambios hechos por el dueño | |
| Alteración de registros cerrados y sellos | `tests/security/db-integrity.test.ts` | |
| Abuso de volumen (búsqueda, exportación, evidencias, cuerpo, consulta lenta) | `tests/security/limits.test.ts`, `tests/e2e/encabezados.spec.ts` (413) | |
| XSS / script inyectado | `tests/e2e/encabezados.spec.ts` (CSP con nonce), regla Semgrep `dangerously-set-inner-html` | |

## Prueba de que las pruebas detectan la regresión (mutación)

Quitando `siteAllowed()` de `loadAlert()` (`src/lib/alerts/service.ts`), `idor.test.ts` falló en
2 casos (atender/resolver y liberación remota de una alerta de TIJ). Restaurado el código, 11/11.

## Resultado

- `npm run test:security`: 14 archivos, **148 pruebas**, 0 fallas.
- `npx playwright test tests/e2e/ataques.spec.ts`: **4/4**.
- No se encontró ningún IDOR nuevo explotable: todas las operaciones probadas ya validaban sitio
  (aplicación) o dueño, y RLS (D-S10) da una segunda barrera en las lecturas.
