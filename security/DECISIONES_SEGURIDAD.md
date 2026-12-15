# Decisiones de seguridad (D-Sxx)

Compromisos operativos tomados durante la fase de seguridad. Cada decisión indica el riesgo
aceptado y el control compensatorio. Las decisiones funcionales generales están en
`docs/DECISIONES.md` (D-xxx).

| ID | Estado | Fecha |
|---|---|---|
| D-S01 … D-S06 | Aprobadas por el responsable del sistema | 2026-12-15 |
| D-S09 … D-S14 | Tomadas en la ola 1 (técnicas, sin impacto operativo adicional) | 2026-12-15 |

## D-S01 — Segundo factor de los guardias
**Decisión:** el guardia se autentica con usuario + contraseña desde una **tableta registrada
y aprobada por un supervisor** (llave de dispositivo no exportable) + **PIN personal de 6
dígitos**. No se exige teléfono personal en caseta. TOTP queda opcional para guardias y es
obligatorio (TOTP o WebAuthn) para los demás roles.
**Riesgo aceptado:** un guardia con la contraseña de otro y acceso físico a una tableta
aprobada necesita además el PIN. **Compensación:** PIN con límite de intentos, la tableta es
revocable al instante y los inicios de sesión quedan auditados con el dispositivo.

## D-S02 — Inactividad y expiración absoluta
Caseta 15 min, administración 30 min, expiración absoluta 12 h (duración del turno), sin
renovación por uso.

## D-S03 — Horas capturadas sin conexión
Se conservan las horas del dispositivo con tope de 72 h, **solo** desde un dispositivo
registrado y solo para operaciones encoladas durante un corte real. Si el desfase con la hora
de recepción supera 15 min se genera una alerta de revisión para el supervisor.

## D-S04 — Actualizaciones mayores de dependencias
Se ejecutan en esta fase (Next 16, Prisma 7, zod 4, vitest 4/5, nodemailer). Si alguna rompe
funcionalidad sin solución en el plazo, se documenta un VEX con justificación y fecha de cierre.

## D-S05 — Antimalware
ClamAV es un servicio **opcional** del compose de producción (~1 GB de RAM). Sin él, la
reencodificación de imágenes (que descarta cualquier carga útil y los metadatos EXIF/GPS) es el
control compensatorio.

## D-S06 — Búsqueda por número de identificación
Tras cifrar el campo solo hay coincidencia exacta mediante un HMAC con llave dedicada. La
búsqueda parcial queda disponible por nombre.

## D-S09 — Roles de base de datos de mínimo privilegio (SEC-003, SEC-020)
- `sca_owner` (prod) / `sca` (dev): dueño del esquema; solo lo usan migraciones, bootstrap,
  seed y respaldos (`MIGRATE_DATABASE_URL`, vía `scripts/db-owner.mjs`).
- `sca_app`: lo usa la aplicación (`DATABASE_URL`). `NOSUPERUSER NOBYPASSRLS`, sin `CREATE` en
  el esquema, sin `TRUNCATE`, sin `UPDATE/DELETE` en `audit_logs`, sellos, inspecciones,
  autorizaciones de excepción; sin acceso a `_prisma_migrations`.
- `sca_readonly`: consultas de soporte/BI; sin acceso a `users` ni `system_settings`.
- El superusuario de PostgreSQL (`postgres`) solo existe dentro de la red interna y no lo usa
  ningún proceso de la aplicación.
- Defensa en profundidad: triggers de inmutabilidad (fila y `TRUNCATE`) incluso para el dueño;
  solo un superusuario puede desactivarlos. El seed de demo los desactiva temporalmente al
  vaciar tablas (nunca se ejecuta en producción: allí se usa `db:bootstrap`).
- **Riesgo aceptado:** un superusuario de PostgreSQL puede alterar la bitácora. **Compensación:**
  verificación horaria de la cadena (alerta crítica `AUDIT_CHAIN_BROKEN`) y exportación firmada
  (Ed25519) que permite demostrar a un auditor el contenido en una fecha.

## D-S10 — RLS por sitio
- Política `site_scope` con `FORCE ROW LEVEL SECURITY` en registros de acceso, vehículos,
  carga, utilitarios, alertas, visitas, patio, evacuaciones y autorizaciones de excepción.
- La variable de sesión `sca.site_ids` se fija por transacción (`withSiteScope()` en
  `src/lib/db.ts`). **Sin variable la política es permisiva**: así siguen funcionando los
  trabajos del sistema (retención, barridos de alertas, reportes) y las rutas que ya filtran
  con `scopedSiteIds()`. RLS es la segunda barrera en consultas de registros, analítica,
  exportaciones y monitor; la primera sigue siendo el filtro de la aplicación.
- Una lista vacía de sitios se traduce a `"-"` y no ve ningún renglón.
- **Riesgo aceptado:** una ruta nueva que no use `withSiteScope()` depende solo del filtro de
  la aplicación. **Compensación:** regla obligatoria en `CLAUDE.md` y pruebas en
  `tests/security/db-integrity.test.ts`.

## D-S11 — Validación de configuración y separación de llaves (SEC-002, SEC-025)
- `src/lib/config-check.ts` se ejecuta al iniciar (`instrumentation.ts`). En producción el
  proceso termina si `AUTH_SECRET` o `ENCRYPTION_KEY` faltan, son débiles o son valores de
  ejemplo conocidos. Con `SCA_DEPLOYMENT=production` además exige contraseñas de BD no
  triviales, `DATABASE_URL ≠ MIGRATE_DATABASE_URL`, URLs `https` y Redis con contraseña.
- Llaves por propósito derivadas con HKDF-SHA256 (`src/lib/keys.ts`): `AUTH_SECRET` firma
  solo el JWT; URLs de evidencias y token de tareas usan llaves derivadas. `ENCRYPTION_KEY` es
  la llave maestra para cifrado de campos, HMAC de búsqueda, PIN de dispositivo y firma de
  bitácora.
- Rotación: ver `security/` (procedimiento en la ola 2). Cambiar `AUTH_SECRET` cierra todas
  las sesiones; cambiar `ENCRYPTION_KEY` requiere recifrar (envoltura de llaves, ola 1.8).

## D-S12 — Contraseñas y bloqueo progresivo (SEC-008, SEC-009, SEC-010)
- **Contraseñas (NIST 800-63B):** mínimo 12, máximo 128 caracteres, cualquier Unicode
  (normalizado NFKC), sin reglas de composición ni expiración periódica. Se rechazan
  repeticiones/secuencias, el nombre o usuario de la persona, palabras del sistema y ~204 000
  contraseñas comunes o filtradas (`data/compromised-passwords.txt.gz`, sin red).
  Have I Been Pwned por k-anonimato es **opcional** (`PASSWORD_BREACH_CHECK=hibp`): requiere
  salida a `api.pwnedpasswords.com`; si no responde en 2 s se usa solo la lista local.
  Las contraseñas existentes siguen siendo válidas; la política aplica al crear o cambiar.
- **Sin enumeración:** mismo mensaje para usuario inexistente, inactivo, bloqueado o con
  contraseña incorrecta; Argon2 se calcula siempre (cuenta ficticia) para igualar el tiempo;
  los contadores se indexan por el texto recibido, exista o no la cuenta.
- **Bloqueo progresivo** (retraso exponencial, contadores en Redis):

  | Clave | Umbral | Espera inicial → máx. | Alerta |
  |---|---|---|---|
  | IP + usuario | 5 fallos | 30 s → 15 min | — |
  | Usuario (cualquier IP) | 10 fallos | 1 min → 30 min | `ACCOUNT_LOCKED` |
  | IP (cualquier usuario) | 20 fallos | 1 min → 1 h | `BRUTE_FORCE` |

  Los fallos de TOTP cuentan igual que los de contraseña. Desbloquear desde
  Administración › Usuarios limpia el contador por usuario.
- **Riesgo aceptado:** un atacante con muchas IPs aún puede retrasar (no bloquear de forma
  permanente) la cuenta de un guardia. **Compensación:** alerta al administrador, desbloqueo
  manual y, en la ola 1.7, los inicios de sesión desde una tableta registrada de la caseta no
  se ven afectados por el contador por usuario.
- **IP del cliente:** se toma el **último** valor de `X-Forwarded-For` (lo agrega el proxy de
  confianza; Caddy descarta los valores enviados por el cliente). Sin proxy delante, la app
  no debe exponerse directamente (ver `docker-compose.prod.yml`).

## D-S13 — Segundo factor obligatorio (SEC-007)
- **Roles:** obligatorio para todos salvo `GUARD` (tableta registrada + PIN, D-S01, ola 1.7) y
  `HOST` (opcional). La lista está en código (`src/lib/auth/mfa-policy.ts`) para que no se
  pueda relajar desde la interfaz; los roles nuevos quedan obligados.
- **Inscripción forzada:** sin factor, `requirePagePermission` redirige a
  `/seguridad/inscripcion` y `getCurrentUser`/`requirePermission` bloquean toda API y Server
  Action. Solo funcionan las acciones de la propia cuenta (`requireSessionUser`).
- **TOTP:** ventana ±30 s, anti-repetición atómica (`totpLastStep`, UPDATE condicional): un
  código no sirve dos veces ni en peticiones simultáneas. Los fallos cuentan para el bloqueo
  progresivo (D-S12).
- **Passkeys (WebAuthn):** `residentKey: required` y `userVerification: required`; el reto de
  inicio de sesión no lista credenciales (no revela qué cuentas tienen passkeys); retos de un
  solo uso de 5 min en `auth_challenges`, separados por propósito; origen y RP ID se toman de
  `APP_URL`. Sin atestación (no se restringe el modelo de llave).
- **Códigos de recuperación:** 10 códigos de 50 bits, se guarda solo su HMAC-SHA256 con llave
  dedicada (`recovery-code/v1`); uso atómico; cada uso se audita (`MFA_RECOVERY_USED`).
  Regenerar exige contraseña.
- **Quitar factores:** exige contraseña (+ código para TOTP) y nunca deja sin factor a un rol
  obligatorio. El restablecimiento por el administrador borra todos los factores y genera alerta.
- **Caseta:** el supervisor que autoriza en la tableta del guardia debe tener TOTP (la passkey
  está ligada a su propio equipo). Un rol obligatorio sin TOTP no autoriza.
- **Demo:** los usuarios de roles obligatorios se inscriben con un secreto TOTP ficticio
  documentado; `SCA_DEMO_HINTS=1` lo muestra en el login solo fuera de producción.
- **Hashes:** Argon2id (m=19 MiB, t=2, p=1, OWASP); un hash con otros parámetros se rehace al
  iniciar sesión (migración transparente).
- **Pendiente (ola 3):** recuperación de contraseña por correo, aviso de inicio de sesión desde
  dispositivo nuevo y SSO (OIDC/SAML).

## D-S14 — Sesiones del lado del servidor (SEC-006, SEC-015)
- **Modelo:** Auth.js sigue emitiendo un JWT cifrado, pero solo como transporte del id de
  sesión (`sid`, 256 bits aleatorios). La tabla `user_sessions` es la fuente de verdad y se
  valida en cada petición (`getSessionUser`). Id nuevo en cada inicio de sesión (sin fijación).
- **Expiración:** absoluta de 12 h desde el inicio de sesión (JWT `authTime` y `expiresAt` en
  BD, sin renovación por uso) + inactividad por rol (caseta 15, admin 30 min) en el navegador,
  en el JWT y en el servidor (`lastSeenAt`, margen de 1 min).
- **Revocación:** cerrar sesión, «cerrar» por equipo y «cerrar todas las demás» (Mi perfil),
  cambio de contraseña (propio: las demás; por el administrador: todas), cambio de rol, baja,
  restablecimiento de 2FA y «Cerrar sesiones» del administrador.
- **Elevación de privilegios:** los permisos se leen de BD en cada petición (D-007), así que
  agregar o quitar permisos a un rol aplica de inmediato sin reutilizar privilegios viejos;
  reasignar el rol de una persona revoca sus sesiones (nuevo id al volver a entrar) y genera
  alerta `PRIVILEGE_CHANGE`.
- **Cookies:** HttpOnly, `SameSite=Strict`, y con HTTPS prefijo `__Host-` (Secure, Path=/, sin
  Domain). En la demo local por http se usa `sca.session` sin Secure (los navegadores no
  guardan cookies Secure por http en todos los casos). **Compromiso:** con Strict, un enlace
  desde un correo abre la pantalla de inicio de sesión aunque haya sesión; tras entrar, la
  app continúa normalmente. Se acepta a cambio de eliminar CSRF por navegación entre sitios.
- **Tiempo real (SEC-015):** el flujo SSE revalida cada 30 s la sesión del servidor, el
  usuario, sus permisos y su alcance; si cambian, envía `revoked` y cierra (el monitor recarga
  y vuelve a evaluar permisos).
- **Alcance de administradores (hallazgo adicional):** las operaciones sobre usuarios
  (desbloquear, 2FA, baja, cerrar sesiones, editar) verifican que el usuario esté en los sitios
  del administrador, y un administrador limitado no puede asignar roles organizacionales.

## D-S15 — Tabletas de caseta registradas, PIN y cola sin conexión cifrada (SEC-005, SEC-022)
Implementa D-S01 y D-S03.
- **Registro (aprobación del supervisor):** un usuario con `devices.manage` (supervisor,
  responsable de seguridad, superadministrador) entra **en la propia tableta** con su segundo
  factor y la registra en Administración → Tabletas de caseta. El navegador genera un par
  ECDSA P-256 con `extractable: false` (IndexedDB `sca-device`); al servidor solo viaja la
  pública (JWK, columna `devices.publicKey`). La sesión con MFA del supervisor presente es la
  aprobación: no existe una cola de solicitudes «pendientes» que un atacante pueda llenar.
  **Compromiso:** reinstalar el navegador o borrar sus datos obliga a registrar de nuevo.
- **Inicio de sesión de oficiales (rol GUARD):** exige prueba de posesión: reto aleatorio de
  un solo uso (2 min, `auth_challenges`) firmado por la tableta, que debe pertenecer a un sitio
  del oficial. Credencial: PIN de 6 dígitos o contraseña. Sin tableta válida el oficial no
  entra aunque la contraseña sea correcta (`device_required`, se audita como intento
  fallido). En su tableta, el oficial no necesita TOTP: tableta = posesión, PIN = conocimiento.
- **PIN:** Argon2id sobre HMAC-SHA256(`device-pin/v1`, usuario:PIN); se rechazan dígitos
  repetidos, secuencias y patrones; 5 fallos seguidos lo bloquean (alerta `ACCOUNT_LOCKED`)
  hasta que el oficial defina otro con su contraseña o el administrador lo restablezca. Un
  PIN solo se acepta junto con una prueba de tableta válida.
- **Contadores (cumple D-S12):** con prueba de tableta válida no aplica el contador por
  usuario, para que alguien fuera de la caseta no pueda bloquear a los oficiales; siguen
  aplicando usuario+IP, IP y el del PIN.
- **Revocación:** marca la tableta, cierra todas sus sesiones (`device_revoked`), genera
  alerta `DEVICE_REVOKED` y deja de aceptar inicios y sincronizaciones.
- **Cola cifrada:** resumen y payload se cifran con AES-GCM-256 (IV aleatorio, AAD con id,
  usuario, tipo y hora). La llave = HMAC(`offline-queue/v1`, usuario:tableta), entregada solo
  a sesiones abiertas desde esa tableta e importada como CryptoKey **no extraíble**. Se borra
  al salir, al vencer por inactividad y al abrir el login; como se deriva en el servidor, el
  mismo oficial recupera la misma llave al volver a entrar en la misma tableta y la cola no se
  pierde. Los registros de otro oficial se ven solo como «registro cifrado de X».
- **Sincronización firmada:** `/api/caseta/sync` exige sesión ligada a una tableta activa y
  encabezados `x-sca-device`, `x-sca-ts` (±5 min) y `x-sca-signature` (ECDSA sobre propósito,
  tableta, hora, método, ruta y cuerpo exacto).
- **Hora de captura (D-S03):** la tableta envía un latido cada minuto (no cuenta como
  actividad de la sesión). Más de 3 min sin contacto se registra como corte
  (`device_outages`). Un registro con más de 2 min de retraso solo se acepta si su hora de
  captura cae dentro de un corte real de esa tableta (±1 min); si no, conflicto y auditoría.
  Más de 15 min de retraso genera alerta `OFFLINE_SYNC_REVIEW` para el supervisor. Máximo 72 h
  (regla existente). **Riesgo residual aceptado:** un oficial que desconecte la tableta a
  propósito puede elegir horas dentro de ese corte; queda acotado al corte, auditado y, si
  pasa de 15 min, revisado.
- **Navegadores:** requiere WebCrypto + IndexedDB por HTTPS (o `localhost`). Sin soporte la
  pantalla de registro lo indica.
