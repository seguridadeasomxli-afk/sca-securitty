# Decisiones de seguridad (D-Sxx)

Compromisos operativos tomados durante la fase de seguridad. Cada decisión indica el riesgo
aceptado y el control compensatorio. Las decisiones funcionales generales están en
`docs/DECISIONES.md` (D-xxx).

| ID | Estado | Fecha |
|---|---|---|
| D-S01 … D-S06 | Aprobadas por el responsable del sistema | 2026-12-15 |
| D-S09 … D-S18 | Tomadas en la ola 1 (técnicas, sin impacto operativo adicional) | 2026-12-15 |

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

## D-S16 — Cifrado de campos sensibles, búsqueda por índice ciego y enmascarado (SEC-013)
Implementa D-S06.
- **Campos cifrados:** número de identificación (`persons`, `restricted_entries`,
  `access_records`), licencia federal (`driver_profiles`, `cargo_access`), teléfonos
  (`persons`, `employees`) y la identificación de acompañantes dentro del JSON
  `cargo_access.companions`. Lista única en `ENCRYPTED_FIELDS` (`src/lib/security/field-crypto.ts`).
- **Cifrado por sobre:** cada valor lleva su propia llave de datos (DEK, 256 bits aleatoria)
  cifrada con AES-256-GCM por la llave maestra `field-kek/v1`; el valor se cifra con la DEK
  (AES-256-GCM, AAD = nombre del campo, así un valor no se puede mover a otra columna).
  Formato `ef1:` + base64url. La llave maestra se deriva de `ENCRYPTION_KEY` (HKDF), que
  vive fuera de la BD y de los respaldos. **Compromiso:** no hay KMS/HSM todavía; el sobre ya
  está preparado para que la KEK pase a un KMS sin cambiar el formato de los datos (solo se
  reenvuelven las DEK). Rotación: nueva versión `field-kek/v2` + reenvolver; queda como
  procedimiento de la ola 3 junto con la rotación de `ENCRYPTION_KEY`.
- **Transparente para la app:** extensión de Prisma (`src/lib/security/field-encryption.ts`)
  aplicada al cliente de `src/lib/db.ts`: cifra al escribir (también en escrituras anidadas),
  descifra al leer a cualquier profundidad y traduce filtros. **Nunca leer estos campos con
  `$queryRaw`** (llegan cifrados) ni compararlos en SQL.
- **Búsqueda (D-S06):** columna `…Hash` = HMAC-SHA256(`field-hmac/v1`, valor normalizado:
  mayúsculas, sin espacios ni guiones). `equals/contains/startsWith` sobre el campo se
  convierten en coincidencia exacta del índice ciego; la búsqueda parcial solo es por nombre.
  Filtrar por teléfono lanza error (no tiene índice). La unicidad (tipo + número, licencia)
  pasó al índice ciego. **Compromiso:** el índice revela igualdad entre registros (dos filas
  con el mismo número tienen el mismo hash); es inherente a buscar sin descifrar.
- **Enmascarado:** `maskTail()` (`src/lib/mask.ts`, últimos 4) en listas, catálogos (formato
  de columna `masked`), detalle de registros, resumen de carga y privacidad. Las alertas ya no
  copian la identificación completa en `details` (se enmascaran también las existentes con la
  migración `20261215150100`).
- **Migración en sitio:** `encryptExistingFields()` (`src/lib/security/field-migration.ts`),
  idempotente, por lotes, con el rol dueño; corre al final del seed, en `db:bootstrap` y a mano
  con `npm run db:encrypt-fields`. Suspende `access_records_guard` solo durante su UPDATE.
- **Riesgo residual:** respaldos anteriores a esta versión siguen teniendo texto plano
  (rotar/caducar según la política de respaldos, ola 2 SEC-018); la bitácora de auditoría
  inmutable no contenía estos campos (verificado: 0 filas).

## D-S17 — Actualización de dependencias y VEX (SEC-004)
Implementa D-S04. Resultado: `npm audit --audit-level=high` sin hallazgos (evidencia
`security/EVIDENCIAS/ola1/npm-audit-sec004.txt`).
- **Actualizaciones mayores:** Next 15.5 → 16.5, Prisma 6.19 → 7.10, zod 3 → 4,
  nodemailer 8 → 10, vitest 3 → 5, eslint-config-next 16.
- **Next 16:** `src/middleware.ts` → `src/proxy.ts` (misma verificación de sesión solamente);
  ESLint con configuración plana nativa. Las reglas nuevas de react-hooks 7 orientadas al React
  Compiler (`set-state-in-effect`, `purity`, `refs`, `preserve-manual-memoization`) quedan como
  aviso: no indican vulnerabilidades y se corrigen por componente. `turbopackIgnore` en las rutas
  de evidencias para que el build standalone no arrastre el proyecto (p. ej. `.env`, `storage/`).
- **Prisma 7:** conexión con el adaptador `@prisma/adapter-pg` (`src/lib/prisma-adapter.ts`,
  quita `?schema=` de la URL y lo pasa al adaptador); URL de la CLI en `prisma.config.ts` (solo
  tipos de `prisma/config`). Los errores de unicidad ya no traen `meta.target`:
  `uniqueViolationTarget()` (`src/lib/db-errors.ts`) lee el índice del adaptador. El contenedor
  ejecuta `migrate deploy` con una CLI aislada en `/opt/prisma-cli` (versión del lockfile y
  overrides de seguridad). La app ya no usa motor binario; `openssl` sigue en la imagen para el
  motor de esquema de las migraciones.
- **Overrides** (dependencias transitivas sin versión corregida del paquete padre): `postcss`
  dentro de `next`; `effect` de `@prisma/config` (7.10.1 fija 3.20.0, vulnerable a ReDoS);
  `uuid` y `unzipper` de `exceljs`; `nodemailer` como par de `next-auth`/`@auth/core` (el
  proveedor de correo de Auth.js no se usa).
- **VEX** (`security/vex/sca.openvex.json`): `glob` (moderada, GHSA-c6wh-w8c3-cv3g) dentro de
  `exceljs → archiver`: *not_affected / vulnerable_code_not_in_execute_path* (archiver solo lo
  carga `WorkbookWriter`, que el SCA no usa). Revisión a más tardar 2027-03-31 o al salir
  exceljs 5.
- **Verificación:** unitarias, integración, seguridad, build, E2E sobre `next start` y E2E
  completo contra la imagen Docker de producción construida con estos cambios.
- **Resuelto en SEC-019 (D-S27):** Dependabot semanal y `npm audit --audit-level=high` + OSV en CI
  para que no vuelva a acumularse deuda.

## D-S18 — CSP con nonce y encabezados de aislamiento (SEC-012)
- **CSP por petición** (`src/lib/security/csp.ts`, aplicada en `src/proxy.ts`): nonce aleatorio
  de 128 bits; `script-src 'self' 'nonce-…' 'strict-dynamic'`, sin `'unsafe-inline'` ni
  `'unsafe-eval'` (este último solo en `next dev`). Next pone el nonce en sus scripts; el script
  de tema (`next-themes`) lo recibe desde el layout raíz. Se agregan `object-src 'none'`,
  `frame-src 'none'` y, con HTTPS, `upgrade-insecure-requests`. Todas las páginas son dinámicas
  (requisito del nonce).
- **Compromiso aceptado:** `style-src` conserva `'unsafe-inline'` porque React y ECharts usan
  atributos `style`, que un nonce no cubre. El CSS inyectado no ejecuta código; las fuentes e
  imágenes externas siguen bloqueadas (`'self'`).
- **Archivos estáticos** fuera del proxy (`offline.html`, `sw.js`): CSP fija sin scripts en línea.
- **Aislamiento:** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy:
  same-origin`, `X-Permitted-Cross-Domain-Policies: none`, HSTS con `preload` (la inscripción en
  la lista de precarga la hace el cliente con su dominio real).
- **COEP no se aplica:** solo sirve para el aislamiento entre orígenes (SharedArrayBuffer y
  temporizadores de alta resolución), que el SCA no usa; con COOP + CORP ya se impide que otro
  origen abra o incruste los recursos. Se reconsidera si algún día se necesita aislamiento.
- **Permissions-Policy por ruta:** cámara solo en `/caseta` y subrutas (fotos y lector QR);
  micrófono, geolocalización, pagos y USB deshabilitados en todo el sitio.
- **Service worker:** guarda la respuesta completa con su CSP, así el nonce del HTML en caché y
  el de su encabezado coinciden sin conexión.
- **Pendiente del cliente:** calificación A+ en SSL Labs / securityheaders.com con el dominio real.

## D-S19 — Reautenticación para acciones sensibles (SEC-021)
- **Ventana:** `user_sessions."reauthAt"` guarda la última confirmación de identidad de esa
  sesión (el inicio de sesión cuenta). Una acción sensible exige que tenga menos de 15 minutos
  (`src/lib/auth/reauth.ts`). Es por sesión: confirmar en un equipo no habilita otro.
- **Cómo se confirma** (`/seguridad/confirmar`): passkey con verificación de usuario, o
  contraseña + código TOTP (o de recuperación). Solo contraseña únicamente para cuentas sin
  ningún segundo factor (roles sin MFA obligatorio). Con passkey y sin TOTP se exige la passkey.
  El código TOTP pasa por `consumeTotp()` (anti-repetición).
- **Fuerza bruta:** contador por usuario (3 libres, después espera progresiva desde 30 s hasta
  15 min); al sexto fallo se **cierra la sesión** (`reauth_failed`) y se levanta una alerta
  `BRUTE_FORCE`: quien no conoce las credenciales de una sesión abierta probablemente la robó.
  Todo intento queda auditado (`REAUTH` / `REAUTH_FAILED`).
- **Acciones protegidas:** matriz de roles, alta/edición/operaciones de usuarios, configuración,
  anonimización ARCO y retención manual, liberación remota de sellos, autorización de
  enmiendas, altas/bajas en la lista restringida, revocar tabletas, agregar un segundo factor
  cuando ya hay uno, y exportaciones (analítica, listado, bitácora firmada, ARCO). Quitar una
  passkey, desactivar TOTP o regenerar códigos ya pedían contraseña (+ código).
- **Mecánica:** las Server Actions llaman `requireRecentAuth(user)`, que redirige a confirmar y
  de vuelta a la página de origen (Referer del mismo origen); los route handlers usan
  `recentAuthRedirect(user, req)` (303). Una descarga pasa por la pantalla «Identidad
  confirmada», que la inicia y ofrece volver. Los destinos se limitan a rutas relativas
  (`safeNext`) para evitar redirecciones abiertas.
- **Compromiso aceptado:** lo capturado en un formulario se pierde si la confirmación venció al
  enviarlo; con la ventana de 15 minutos y el inicio de sesión contando como confirmación, es
  poco frecuente y preferible a conservar datos en el cliente.
- **No se protege** el PDF de evacuación (emergencia: no debe haber fricción) ni las acciones
  de caseta.

## D-S20 — Evidencias: reencodificación, antimalware, alcance y marca de agua (SEC-014)
- **Solo imágenes.** Las evidencias salen de la cámara o del panel de firma; el PDF ya no se
  acepta (no había flujo que lo subiera y era el vector de contenido activo).
- **Reencodificación** con `sharp` (`src/lib/security/image-sanitize.ts`) antes de guardar:
  se aplica la orientación y se descartan EXIF/XMP/IPTC (GPS, equipo, fecha), perfiles y todo
  byte ajeno a los píxeles (polyglots, cargas tras el fin del archivo). Lado mayor ≤ 2560 px;
  más de 40 MP se rechaza (bomba de descompresión). El `sha256` guardado es el del archivo
  limpio.
- **Antimalware opcional:** ClamAV (`clamd`, INSTREAM) si existe `CLAMAV_HOST` (perfil
  `antivirus` de `docker-compose.prod.yml`). Infectado → rechazo + alerta `MALWARE`. Caído →
  rechazo (falla cerrado) + alerta `CONFIG`, salvo `CLAMAV_FAIL_OPEN=true`. Es opcional porque
  la reencodificación ya neutraliza las cargas en imágenes; el escaneo deja evidencia del
  intento. Tiempo máximo 4 s (corre dentro de la transacción del registro).
- **URL firmada ligada al usuario:** el HMAC (`evidence-url/v1`) cubre id + usuario +
  expiración; una URL copiada a otra cuenta da 403. `latestEvidenceUrls` firma para el usuario
  de la petición (sin usuario no genera URLs).
- **Alcance:** `evidences.siteId` (migración que lo rellena desde el prefijo de la llave). Al
  servir se exige `canAccessSite`; si no tiene sitio solo la ve quien tiene alcance global.
  Fuera de alcance responde 404 (no confirma que exista).
- **Auditoría de vistas:** `EVIDENCE_VIEW` en la bitácora, una por usuario y evidencia por hora
  (las miniaturas de las listas se piden muchas veces; sin dedupe saturarían la cadena).
- **Marca de agua** en identificaciones (`ID_PHOTO`, `DOCUMENT`): «SCA usuario fecha UTC»
  en diagonal, aplicada al servir (no se guarda) con una fuente de mapa de bits propia (la
  imagen de producción no trae fuentes). Se sirve con `no-store`.

## D-S21 — Límites por usuario, por ruta y de tiempo de consulta (SEC-027)
- **Cuotas por usuario** (`src/lib/security/limits.ts`, ventana fija en Redis): búsquedas y
  escaneos de caseta 120/min, registros de caseta 60/min, evidencias 400/h, exportaciones 20/h,
  sincronización sin conexión 120/min por tableta. Son holgadas para la operación en hora pico
  (un oficial no registra un acceso por segundo) y frenan scripts o una cuenta comprometida.
  Las Server Actions de caseta usan `requireWithQuota(permiso, cuota)`; los route handlers
  `quotaResponse()` (429 + `Retry-After`). Pasar la cuota de exportación levanta `MASS_EXPORT`
  (una vez por ventana). La cola sin conexión trata el 429 como pausa y reintenta después.
- **Cuerpo por ruta:** el proxy rechaza con 413 un `Content-Length` mayor al límite: Server
  Actions 10 MB (una entrada de carga lleva hasta 17 fotos de inspección), `/api/caseta/sync`
  2.5 MB, resto de `/api` 64 KB, otros POST 1 MB. Las rutas que leen cuerpo lo hacen con
  `readBodyLimited()`, que corta el flujo aunque no haya `Content-Length`. Caddy mantiene su tope
  global de 12 MB. Cada evidencia ≤ 4 MB (la cámara entrega JPEG ≤ 1280 px, ~300 KB).
- **Tiempo de consulta:** la conexión de la app fija `statement_timeout` 30 s
  (`DB_STATEMENT_TIMEOUT_MS`) e `idle_in_transaction_session_timeout` 60 s; el rol `sca_app`
  los trae también (`roles.sql`) por si otro cliente usa sus credenciales; `sca_readonly` 120 s.
  Migraciones, seed y bootstrap (rol dueño) no tienen límite.
- **Compromiso aceptado:** Next solo permite un límite global para Server Actions; el límite
  fino por acción lo dan los esquemas Zod (número de fotos) y el tamaño por evidencia.

## D-S22 — Bitácora estructurada, correlación y anomalías (SEC-016)
- **Formato:** una línea JSON por evento (`ts`, `level`, `event`, `requestId` y campos) en
  stdout/stderr (`src/lib/log.ts`), lista para el recolector del cliente (Loki, ELK, CloudWatch).
  `SCA_LOG_FORMAT=pretty` para leerla en desarrollo (predeterminado con `next dev`);
  `SCA_LOG_LEVEL` filtra. Ya no hay `console.*` en el servidor.
- **Enmascarado automático:** claves sensibles (contraseña, token, TOTP, PIN, cookie,
  identificación, licencia, teléfono, foto, firma…) se registran como `[oculto]`; en los
  textos se enmascaran correos (`j***@e***.mx`), números de 6+ dígitos (solo últimos 4), JWT,
  `Bearer`, data URLs y cadenas tipo token. Los errores se registran como nombre, mensaje y 8
  líneas de pila, también enmascarados. Los IDs internos (`userId`, `siteId`, `requestId`…) se
  conservan para correlacionar.
- **Correlación:** el proxy asigna `x-request-id` a cada petición (conserva uno entrante solo
  si está bien formado: evita inyección en la bitácora) y lo devuelve en `X-Request-Id`. Un error
  inesperado en caseta muestra «ref. xxxxxxxx» (8 primeros caracteres) para encontrarlo.
  `onRequestError` (instrumentation) registra los errores no atrapados de páginas, acciones y
  rutas.
- **Anomalías → `raiseSecurityAlert`:** 3 intentos en 10 min de un usuario sobre otro sitio
  (`siteAllowed()` / `recordCrossSiteDenied()`: detalle de registros, alertas, entregas de
  turno, evidencias, casetas, evacuaciones, enmiendas, citas) → `CROSS_SITE_DENIED`. Picos
  globales en 5 min: más de 200 respuestas 401, 100 de 403 o 25 errores 500 → `TRAFFIC_SPIKE`.
  Cada alerta se emite una vez por ventana. Fuerza bruta, exportación masiva, cadena rota y
  dispositivo revocado ya alertaban (olas 1 y 2.4).
- **Retención de la bitácora de servidor:** la define el recolector del cliente; la bitácora
  de auditoría (BD) sigue siendo la fuente de verdad de las acciones de usuario.

## D-S23 — Recuperación de contraseña, aviso de equipo nuevo y divulgación (SEC-011, SEC-026)
- **Recuperación de autoservicio:** `/recuperar` pide usuario o correo y responde siempre el
  mismo mensaje (no revela si la cuenta existe). Límite 5 solicitudes/h por IP y 3/h por
  cuenta. El enlace lleva un token aleatorio de 32 bytes; en BD solo se guarda su HMAC
  (`deriveKey("password-reset/v1")`), caduca en 15 min, es de un solo uso (consumo atómico) y
  una solicitud nueva invalida las anteriores. La página del token usa `no-referrer`.
- **Al restablecer:** la contraseña nueva pasa por `checkNewPassword()`, se revocan todas las
  sesiones (`password_change`), se limpian los contadores de fallos, se audita
  `PASSWORD_RESET` y se envía correo de confirmación. **El segundo factor no se restablece:**
  quien tenga TOTP/passkey lo seguirá necesitando para entrar; perder el factor sigue siendo
  un trámite con un administrador (identidad verificada en persona). Los oficiales de caseta
  siguen además atados a la tableta registrada.
- **Aviso de equipo nuevo:** cookie `sca_kd` (httpOnly, 400 días) con un identificador
  aleatorio; en BD solo su HMAC (`known-device/v1`) por usuario. Inicio de sesión desde un
  equipo no conocido → notificación en la app, correo y auditoría `NEW_DEVICE_LOGIN` con
  navegador/sistema e IP. El primer equipo de una cuenta no se notifica (evita avisos en el
  alta). Un fallo del aviso nunca bloquea el inicio de sesión.
- **Divulgación responsable:** `/.well-known/security.txt` (RFC 9116) con `Expires` calculado a
  un año, contacto de `SCA_SECURITY_CONTACT` (en producción `config-check` avisa si falta, igual
  que `SMTP_HOST`) y política en `/divulgacion`.
- **OIDC / Entra ID:** se documenta la integración (`security/OIDC_ENTRA_ID.md`) pero no se
  activa: depende del inquilino del cliente.

## D-S24 — QR de cita y gafete firmados, verificados en línea (SEC-023, SEC-024)
- **QR de cita:** `SCA-VISITA:<token>.<firma>`; la firma es HMAC-SHA256 truncado a 128 bits
  con llave propia (`visit-qr/v1`) sobre token, sitio y fin de la cita. Quien lea la BD o un
  respaldo obtiene el token pero no puede fabricar el QR; cambiar el sitio o alargar el horario
  invalida la firma. La validez real (estado, ventana de 2 h antes hasta el fin, un solo uso,
  sitio) se sigue verificando en línea. Las citas creadas antes de este cambio
  (`qrSigned=false`) aceptan su QR original para no invalidar correos ya enviados.
- **Gafete de empleado:** `SCA-GAFETE:<id>.<versión>.<firma>` (`badge-qr/v1`). En caseta se
  exige firma válida, empleado vigente y **versión actual**: reemitir (Catálogos → Empleados →
  Gafete firmado, con reautenticación y auditoría `BADGE_REISSUE`) anula de inmediato un gafete
  perdido o no devuelto. Ver o imprimir el QR también se audita (`BADGE_PRINT`).
- **Límite asumido:** un QR estático vigente se puede fotocopiar; la firma no lo evita. Por eso
  la caseta muestra nombre y número para cotejo visual, el gafete se reemite ante pérdida, y
  un código falso o revocado se retiene. Un gafete con chip o QR dinámico queda fuera de alcance.
- **Transición:** el código impreso heredado (sin firma) se acepta hasta
  `SCA_BADGE_REQUIRE_SIGNED=true` (en producción `config-check` avisa mientras no esté activo).
  El número de empleado tecleado sigue valiendo: es identificación manual por el oficial.
- **Detección:** cada QR de cita con firma inválida, gafete falsificado o revocado se registra;
  3 en 10 min en un sitio → alerta `FORGED_CODE`.
- **SEC-024:** ya corregido en la ola 1; una prueba recorre el código y falla si algún
  `createCipheriv/createDecipheriv` GCM no fija `authTagLength: 16`.

## D-S25 — Imagen y contenedores de producción endurecidos (SEC-017)
- **Imagen final distroless** (`gcr.io/distroless/nodejs22-debian13:nonroot`; Debian 13 desde SEC-019, la 12 traía CVE de OpenSSL/glibc sin reconstruir): sin shell, sin
  gestor de paquetes, sin npm, usuario 65532. Se compila en `node:22-trixie` (trae openssl y
  certificados: no hay `apt-get`). El arranque (`scripts/docker-entrypoint.mjs`) migra con el rol
  dueño en un proceso hijo y quita `MIGRATE_DATABASE_URL` del entorno antes de cargar la app.
  Consecuencia: no se puede entrar al contenedor de la app con `sh`; diagnóstico con
  `docker logs`, `docker cp` o una imagen de depuración aparte.
- **Todas las imágenes fijadas por digest** (base, postgres, redis, caddy, clamav; también en el
  compose de desarrollo). Dependabot propone las actualizaciones (3.3).
- **Compose de producción:** todos los servicios con `read_only`, `cap_drop: [ALL]` (postgres y
  redis solo recuperan las capacidades que su entrypoint usa para ajustar el volumen y bajar de
  usuario; caddy solo `NET_BIND_SERVICE`), `no-new-privileges`, `pids_limit`, bitácora rotada
  (10 MB × 5) e `init` en la app. El código es de root y la app solo escribe en `/app/storage`
  (volumen) y en la caché tmpfs.
- **Verificación automática:** `bash scripts/verificar-contenedores.sh [reporte.md]` levanta la
  pila de producción con secretos aleatorios y comprueba 50 controles (usuario, shell, solo
  lectura, capacidades, digests, puertos, red interna, contraseña de Redis, HTTPS/HSTS/CSP,
  migraciones y rol `sca_app`). Evidencia: `security/EVIDENCIAS/ola3/contenedores-sec017.md`.
- **Construcción detrás de un proxy con CA propia:** `docker build --secret id=ca,src=ca.crt`.
- **SBOM** CycloneDX 1.6 de dependencias de producción en `security/sbom/`; escaneo Trivy y
  firma de la imagen (Cosign) en el pipeline (3.3).

## D-S26 — Respaldos cifrados, inmutables fuera de sitio y restauración probada (SEC-018)
- **Hallazgo durante la corrección:** con `FORCE RLS` (D-S10) `pg_dump` con el rol dueño falla
  («query would be affected by row-level security policy»): el servicio de respaldo de producción
  no generaba archivos. Nuevo rol `sca_backup` (BYPASSRLS + `pg_read_all_data`, transacciones de
  solo lectura por omisión, solo `INSERT` en `backup_runs`); el contenedor ya no tiene la
  credencial del dueño. Prueba: `tests/security/backups.test.ts`.
- **RPO 1 h:** `pg_dump` horario alineado al reloj. WAL continuo queda documentado como opción
  (`security/RESPALDOS.md` §6), no activado: más operación para el cliente.
- **Cifrado age** por streaming (librería oficial `age-encryption`): el formato es estándar y se
  descifra también con la CLI `age`. En el servidor solo hay llaves públicas; dos destinatarios:
  maestra (fuera del servidor, dos custodios) y de prueba (secreto de Docker para la prueba
  mensual; riesgo aceptado y opción de omitirla documentados).
- **Fuera de sitio inmutable:** S3 o compatible con Object Lock **COMPLIANCE** 35 días; la
  credencial del servidor no puede borrar (política IAM sin `Delete*`). Probado contra un S3
  emulado: borrar y acortar retención → `AccessDenied`.
- **Prueba de restauración mensual automática:** hash vs manifiesto, copia remota y retención,
  descifrado, `pg_restore` en un PostgreSQL temporal dentro del contenedor, tablas y filas vs
  conteo al respaldar, RTO medido, reporte `.md`/`.json` en `respaldos/pruebas`.
- **Vigilancia desde la app:** `backup_runs` (inmutable; la app solo lee) + tarea `respaldos`
  cada 15 min → `BACKUP_FAILED` (correo y notificación) por respaldo de más de 2.5 h, fallido, sin
  copia remota, sin cifrar en producción, prueba fallida o más de 35 días sin prueba. Tarjeta en
  Auditoría.
- **Imagen de respaldo:** `postgres:16-alpine` + Node copiado de `node:22-alpine` (ambas por
  digest, sin `apk`); usuario 70, solo lectura, sin capacidades, grupo de la app para leer
  evidencias. En producción no arranca sin destinatarios age.
- **Restauración:** `scripts/restaurar.sh` verifica el hash del manifiesto, descifra con la imagen
  de respaldo (sin instalar age, sin red) y restaura con `--role` del dueño en una transacción.

## D-S27 — Pipeline de seguridad en CI, cadena de suministro y proceso de cambios (SEC-019)
- **Herramientas por imagen fijada, no por acción de terceros:** Gitleaks, Semgrep, Trivy y ZAP
  corren como contenedores fijados por digest; OSV-Scanner como binario de GitHub Releases
  verificado por SHA-256. Así se evita el riesgo de una acción de terceros comprometida (caso
  real: etiquetas reescritas en acciones populares). Las acciones que sí se usan (checkout,
  setup-node, upload-artifact, CodeQL, dependency-review, cosign-installer) van fijadas por SHA
  de commit; Dependabot las actualiza. `zizmor` y `actionlint` auditan los workflows en cada PR.
- **Qué bloquea y qué informa:**
  - *Bloquea:* secretos nuevos (Gitleaks), las 9 reglas propias de Semgrep (`.semgrep/sca.yml`,
    que convierten en compuerta las reglas de CLAUDE.md), eslint-plugin-security, npm audit
    alto/crítico, OSV sin excepción vigente, dependencia nueva con vulnerabilidad alta o licencia
    GPL/AGPL (PR), tipos/lint/pruebas (unitarias, integración, seguridad, E2E), controles de
    contenedores, Trivy alto/crítico *con corrección* en las imágenes propias y en los
    Dockerfiles, ZAP con cualquier hallazgo pasivo nuevo.
  - *Informa (Code Scanning / artefactos):* paquetes del registro de Semgrep (se triagean y lo
    confirmado se vuelve regla propia), Trivy de imágenes de terceros (postgres, redis, caddy:
    hoy tienen CVE corregibles sin reconstrucción upstream; servicios sin puertos publicados y sin
    capacidades; Dependabot sube el digest en cuanto salga).
- **Matriz de autorización en CI:** `tests/unit/authz-coverage.test.ts` recorre todas las rutas de
  API y Server Actions y exige una guarda (`requirePermission`, `getCurrentUser`, …) salvo las
  públicas listadas con su justificación; y fija la matriz rol × permiso en
  `security/matriz-permisos.json` para que un cambio de privilegios aparezca en el diff y lo
  revise CODEOWNERS. Límite: es estático (verifica que la guarda exista, no que vaya antes del
  acceso a datos); la matriz dinámica rol × endpoint × sitio es de la ola 4.
- **BD de CI como producción:** el dueño del esquema no es superusuario (con superusuario, RLS no
  aplica y las pruebas de FORCE RLS pasarían sin probar nada; la simulación local lo detectó).
  `scripts/ci-pruebas.sh` lo crea así y falla si el dueño resulta superusuario.
- **eslint-plugin-security:** `detect-object-injection` y `detect-non-literal-fs-filename`
  apagadas (ruido en TypeScript tipado; lo cubren Semgrep/CodeQL). Los regex marcados se
  reescribieron sin `.*` ni cuantificadores anidados y con límite de longitud (pruebas ReDoS);
  los dos acotados que quedan llevan comentario de revisión.
- **Excepciones con caducidad:** `osv-scanner.toml` exige `ignoreUntil` (≤ 6 meses) y una
  declaración VEX `not_affected`; `tests/unit/supply-chain.test.ts` lo verifica. Gitleaks:
  `.gitleaksignore` solo por huella (commit:archivo:regla:línea) para valores de demo y la llave de
  ejemplo histórica de SEC-025; las pruebas unitarias van en la lista de rutas permitidas.
- **ZAP:** baseline (pasivo) nocturno contra la app construida en el runner sin sesión;
  `.zap/rules.tsv` pone todo en FAIL salvo dos excepciones revisadas (`style-src 'unsafe-inline'`,
  D-S18; «sin token anti-CSRF», falso positivo por la verificación de Origin de Server Actions y el
  token de Auth.js) e informativas. El escaneo contra staging real queda manual
  (`workflow_dispatch` con la URL) porque requiere infraestructura del cliente.
- **Firma:** en `main`, imágenes publicadas en GHCR por digest, firmadas con Cosign sin llaves
  (OIDC de GitHub, Rekor) y con el SBOM CycloneDX adjunto como atestación. En producción se
  recomienda desplegar por digest y verificar la firma (`security/PROTECCION_RAMAS.md` §5).
- **Base distroless Debian 13:** Trivy detectó CVE corregibles en la base Debian 12 sin
  reconstrucción upstream (SEC-029); se cambió a `nodejs22-debian13` y se compila en
  `node:22-trixie` (mismo glibc).
- **Fuera del código (requiere administrador del repositorio):** reglas de protección de `main`,
  secret scanning con push protection, alertas de Dependabot, reporte privado de
  vulnerabilidades y permisos de Actions. Pasos exactos en `security/PROTECCION_RAMAS.md`.

## D-S28 — Matriz dinámica de autorización rol × ruta × sitio (ola 4.1)
- **Generada del código, verificada contra la app en ejecución:** `tests/e2e/matriz-autorizacion.spec.ts`
  lee cada `page.tsx` de `src/app/(app)` (su `requirePagePermission`), los catálogos de
  `src/lib/catalogs/definitions.ts` y las APIs GET, inicia sesión real con los 6 roles demo
  (contraseña + TOTP; el oficial con tableta registrada) y pide cada ruta sin seguir
  redirecciones. 810 celdas: sin sesión, sin permiso, con permiso y, en las rutas con `[id]`,
  un recurso del sitio propio (MXL) y otro de un sitio ajeno (TIJ).
- **Resultados aceptados:** sin permiso solo `/sin-acceso` (403 en API); con permiso 200,
  reautenticación o «elige caseta» (no muestra datos); recurso ajeno a un rol limitado solo 404.
  Las pantallas de caseta ligadas a la caseta activa niegan el recurso ajeno incluso a roles
  organizacionales (correcto: la caseta es de un sitio).
- **Una página nueva entra sola a la matriz**; si tiene `[id]`, falla hasta que se agregue su
  tipo de entidad en `ENTITY` (así nadie la deja sin la prueba de sitio ajeno).
- **Prueba de que detecta regresiones:** quitando el filtro de sitio y RLS del detalle de
  registros, la matriz falló en la celda `supervisor.mxl /registros/[id] TIJ` (ok en vez de 404).
  Quitando solo el filtro de la aplicación no falló porque RLS seguía negando: la defensa en
  profundidad (D-S10) funciona.
- **Límite:** las Server Actions (POST con id de acción de Next) no se recorren por HTTP; las
  cubre la cobertura estática de guardas (D-S27) y las pruebas de ataque de `tests/security/`.
- **Hallazgo durante la prueba (calidad del seed):** el generador podía dar a una persona
  externa dos entradas abiertas a la vez si corría a media jornada (choque con el índice
  `access_records_open_person_key`; fallaba al azar también en CI). Corregido con el mismo
  control de ocupación que ya usaban choferes y gafetes.

## D-S29 — Pruebas de ataque a nivel de servicio y contra la app (ola 4.2)
- **IDOR a nivel de servicio** (`tests/security/idor.test.ts`): se llama directo a las funciones
  de dominio con un usuario real que *sí* tiene el permiso pero no el sitio (o no es el dueño),
  porque ahí vive la validación por id; la matriz HTTP (D-S28) no puede recorrer Server Actions.
  Cada caso revisa que la BD no cambie, no solo que haya error.
- **CSRF de Server Actions**: se confía en la verificación de origen de Next (Origin ≠ Host →
  rechazo) más `SameSite=Strict`; no se agrega token propio. La prueba E2E obtiene el id real de
  una acción y comprueba rechazo con Origin ajeno y éxito con el propio (control positivo). Next
  registra el rechazo como error no manejado (`request.unhandled`): es ruido aceptado y sirve
  de señal en la bitácora.
- **Datos ausentes**: los casos que dependen del seed (p. ej. un remolque en patio de TIJ) se
  omiten si no hay datos; el seed de 90 días siempre los tiene, y la evidencia lo registra.
- Sin hallazgos nuevos: no se abrió SEC-030.

## D-S30 — Paquete documental generado desde el código y RLS de evidencias (ola 4.3)
- **Documentos generados, no escritos a mano:** `scripts/documentos-seguridad.ts` produce
  `security/docs/generados/` (permisos por rol, rutas/APIs/Server Actions con su guarda e
  inventario de datos con cifrado, RLS y triggers leídos del catálogo de PostgreSQL) y
  `security/MATRICES.xlsx`. `tests/security/documentos.test.ts` falla si quedan desactualizados,
  así el inventario no envejece. El Excel no se compara (binario): se regenera con el mismo comando.
- **SEC-030:** `evidences` entra a RLS. La ruta de evidencias valida el sitio en la aplicación
  (y registra el intento cruzado, D-S22) **y** relee la fila con `withSiteScope`.
- **Riesgo aceptado:** quedan sin RLS las tablas con `siteId` que son catálogo o configuración
  (`badges`, `checkpoints`, `docks`, `zones`, `shifts`, `overstay_rules`, `shipments`,
  `user_sites`) y dos con datos personales: `employees` y `restricted_entries`. En la lista
  restringida un renglón sin sitio es **global** y debe verse siempre; con la política actual
  (`siteId` nulo no coincide) RLS lo ocultaría y una persona vetada podría entrar. `employees`
  se consulta al resolver gafetes y anfitriones fuera de `withSiteScope`. Compensación: el
  filtro por sitio del motor de catálogos (`baseWhere`/`assertSiteAllowed`), la matriz dinámica
  (D-S28) y las pruebas IDOR (D-S29). Revisar si se agrega una política que admita `NULL`.
- **Pentest interno como prueba, no como informe suelto:** `tests/e2e/wstg.spec.ts` corre con la
  suite E2E en CI contra el build de producción; `WSTG_EVIDENCIA=1` deja el resultado en
  `security/EVIDENCIAS/ola4/pentest-wstg.json`. Hallazgo: SEC-031 (métodos HTTP), corregido en
  Caddy en lugar de en la app porque Next falla al construir la petición `TRACE` antes de llegar a
  `src/proxy.ts`; la prueba unitaria evita que una ruta nueva con otro método quede bloqueada sin
  que nadie lo note. TLS del dominio real queda para el pentest externo (no hay dominio local).
