# Registro de decisiones

Decisiones tomadas ante ambigüedades del requerimiento, con criterio de operación de
seguridad patrimonial. Formato: contexto → decisión → consecuencia.

## D-001 · Esquema completo desde la Fase 1
El seed de la Fase 1 exige 90 días de datos realistas de accesos, que pertenecen a las
fases 2 y 3. **Decisión:** el esquema Prisma contiene desde el inicio todas las entidades
(registros, sellos, inspecciones, alertas, auditoría). Las fases posteriores agregan
pantallas y reglas, no tablas base, lo que reduce migraciones destructivas.

## D-002 · Nombres de tablas y columnas
Tablas en inglés `snake_case` plural (`access_records`); columnas en `camelCase`
(convención por defecto de Prisma). Todo texto visible al usuario en español (México).

## D-003 · Personas: Employee separado de Person
Los empleados tienen ciclo de vida propio (alta/baja, gafete permanente, nivel de acceso,
importación desde RH). Visitantes, contratistas, proveedores y choferes son `Person`
(con `DriverProfile` para la licencia federal). `AccessRecord` referencia a uno u otro y
guarda *snapshots* (nombre, empresa) para que el histórico no cambie si el catálogo cambia.

## D-004 · Niveles de acceso por tipo de zona
Los niveles de acceso son organizacionales, pero las zonas son por sitio. **Decisión:**
`AccessLevel.allowedZoneTypes` guarda tipos de zona (Patio, Andenes, Oficinas...). Así un
nivel “Visitante oficinas” significa lo mismo en Mexicali y en Cuautitlán.

## D-005 · Horas en UTC, presentación por sitio
Todas las columnas son `timestamptz`. La conversión a la hora local se hace siempre con
`Site.timezone` (`src/lib/time.ts`), nunca con la zona del navegador ni del servidor. Los
rangos de fechas de filtros se interpretan en la zona del sitio seleccionado
(o `America/Mexico_City` cuando se consultan varios sitios).

## D-006 · Bitácora de auditoría inmutable
`audit_logs` tiene un trigger que rechaza `UPDATE` y `DELETE`, y cada fila guarda
`hash = SHA-256(prevHash + contenido)`, lo que permite verificar la cadena. `TRUNCATE`
solo lo ejecuta el seed de desarrollo.

## D-007 · Permisos verificados contra BD en cada acción
El JWT de sesión solo identifica al usuario. Permisos, sitios y casetas se cargan de BD en
cada petición del servidor (cacheado por petición). Revocar un permiso o desactivar un
usuario tiene efecto inmediato sin esperar a que expire la sesión.

## D-008 · Inactividad de sesión
Doble control: (1) el JWT guarda `lastActivity` y se invalida en el servidor al superar el
límite; (2) un temporizador en el cliente cierra sesión al cumplirse el tiempo sin
interacción. El límite se toma de `Role.idleTimeoutMinutes` (Guardia = 15 min) o del
ajuste global `session.idleTimeoutMinutes` (30 min).

## D-009 · Contraseñas y 2FA
Hash **Argon2id** (`@node-rs/argon2`). Bloqueo de 15 min tras 5 intentos fallidos.
2FA TOTP (RFC 6238, 30 s, 6 dígitos) opcional para todos y **recomendado** para
Superadministrador y Responsable de Seguridad; el secreto se cifra con AES-256-GCM
usando `ENCRYPTION_KEY`.

## D-010 · Tiempo real por Server-Sent Events + Redis pub/sub
El requerimiento permite Socket.IO o SSE. Se elige **SSE** con Redis pub/sub: funciona
con route handlers de Next.js sin servidor personalizado, atraviesa proxies HTTP y la
comunicación es unidireccional (servidor → monitor). Las acciones de caseta siguen siendo
peticiones HTTP normales. En la Fase 4 el bus se implementó con PostgreSQL `LISTEN/NOTIFY`
en lugar de Redis pub/sub (ver D-035).

## D-011 · Idempotencia para la cola offline
Cada registro de acceso lleva `clientId` (UUID generado en la tablet) con índice único.
La sincronización reintenta sin crear duplicados: un `clientId` repetido devuelve el
registro existente.

## D-012 · Remolques con estancia propia (drop & hook)
`YardStay` representa la estancia de un remolque/contenedor en patio, ligada a la carga
que lo trajo y a la que se lo llevó, que pueden ser distintas. `CargoAccess` distingue
`entryTrailer` y `exitTrailer`.

## D-013 · Sellos con fase
Los sellos se registran con fase `ENTRY`, `LOADING` (colocados al cargar en sitio) y
`EXIT`. Los sellos esperados a la salida son los de `LOADING` si existen; si no, los de
`ENTRY`. Los de entrada se comparan con `Shipment.documentedSeals` cuando hay embarque.

## D-014 · Utilitarios: el registro abre con la salida
Para utilitarios y camionetas de la empresa el ciclo natural es salida → regreso, por lo
que se modelan en `UtilityTrip` (no en `VehicleAccess`) con kilometraje y combustible de
salida y regreso.

## D-015 · Catálogos con motor genérico
Los catálogos administrativos se definen de forma declarativa
(`src/lib/catalogs/definitions.ts`): campos, validación Zod, columnas, permiso y búsqueda.
Una sola implementación de listado / alta / edición / baja lógica con auditoría sirve a
todos, lo que garantiza comportamiento consistente.

## D-016 · Interfaz: componentes estilo shadcn/ui escritos en el repo
Los componentes base (`src/components/ui`) siguen la API y estilos de shadcn/ui (Tailwind
+ `class-variance-authority`) y se versionan en el repo, como recomienda shadcn. Se usan
`<select>` nativos en formularios de caseta por ser más rápidos y confiables en tablet.

## D-017 · Datos de demo ficticios
El seed genera empresas, RFC, personas y placas **ficticios** con un generador
determinístico (misma semilla → mismos datos). Ningún dato corresponde a personas reales.

## D-018 · Fechas sin hora (vigencias) a las 12:00 UTC
Los campos que son solo fecha (vigencia de documentos, licencias, gafetes) se guardan
como `timestamptz` a las 12:00 UTC del día indicado. Así la fecha se muestra igual en
cualquier zona horaria de México (UTC−5 a UTC−8) sin correrse un día.

## D-019 · Organización única por defecto
El modelo admite varias organizaciones (`Organization`), pero la Fase 1 opera con una sola
(`org_default`). Todo registro de catálogo y usuario cuelga de ella; la multiempresa real
queda fuera del alcance actual.

## D-020 · Chofer y acompañantes de carga también son `AccessRecord`
Además del `CargoAccess`, el chofer y sus acompañantes generan un `AccessRecord`
(tipo `DRIVER`) ligado por `cargoAccessId`. Así "personas dentro", evacuación y
analítica de personas cuentan a todos sin consultas especiales por tipo de acceso.

## D-021 · Índices parciales fuera del esquema Prisma
Las restricciones "un solo registro abierto por empleado / gafete / placa / tracto /
remolque en patio" son índices únicos parciales (`WHERE ... IS NULL`) creados con SQL en
la migración `audit_immutable`. Prisma no los representa ni los elimina. Al crear nuevas
migraciones, usar `prisma migrate dev --create-only` y revisar el SQL antes de aplicar.

## D-022 · Almacenamiento S3 opcional hasta la Fase 2
MinIO dejó de publicar imágenes gratuitas en Docker Hub (`minio/minio`, `minio/mc`), por lo
que `docker compose` fallaba al descargarlas. Como la Fase 1 no guarda archivos, el servicio
pasa al perfil `storage` y no se levanta por defecto. En la Fase 2 (fotos) se elegirá un
reemplazo S3-compatible mantenido (p. ej. SeaweedFS o RustFS); `src/lib/storage.ts` usa la
API S3 estándar, así que solo cambia la configuración.

## D-023 · Evidencias en disco local o S3, servidas con URL firmada
Resuelve D-022. `STORAGE_DRIVER=local` (por defecto) guarda fotos, identificaciones y firmas
en `STORAGE_LOCAL_DIR` (`./storage`; volumen `evidencias` en Docker); `STORAGE_DRIVER=s3`
usa cualquier servicio compatible con S3 (AWS, SeaweedFS, RustFS…) con las variables `S3_*`.
Los archivos nunca se exponen directo: `/api/evidencias/[id]?e=…&s=…` exige sesión activa,
una firma HMAC (con `AUTH_SECRET`) vigente 10 min y que el sitio de la evidencia esté en el
alcance del usuario. El tipo se valida por bytes mágicos (JPEG/PNG/WebP, máx. 2 MB) y el
cliente comprime a JPEG antes de enviar. Cada consulta individual de evidencia se audita.

## D-024 · Oficial de caseta limitado a sus casetas asignadas
Un usuario con `checkpointIds` solo registra en esas casetas (elige una si tiene varias;
se recuerda en la cookie `sca_cp` del dispositivo). Usuarios sin casetas asignadas
(supervisor, seguridad) eligen cualquier caseta de su alcance. El turno (horario) del
oficial no se valida al registrar (ver D-041); el cierre y entrega de turno es D-040.

## D-025 · Lista restringida: bloqueo vs. autorización de supervisor
La coincidencia se busca por persona, identificación normalizada, nombre normalizado y
empresa (id o RFC), respetando sitio y vigencia. `BLOCK` niega siempre: crea un registro
`DENIED` con evidencias y una alerta CRÍTICA. `REQUIRES_SUPERVISOR`, documentos vencidos
y empresa suspendida exigen que un supervisor capture **en la misma tableta** su usuario,
contraseña (y TOTP si lo tiene) más una justificación; se valida el permiso
`exception.authorize` y que el sitio esté en su alcance, con límite de intentos. Cada
intento genera una alerta; al autorizar, la alerta queda atendida y ligada a la
`ExceptionAuthorization`. Se eligió autorización presencial en lugar de remota para que el
caso de aceptación funcione sin tiempo real (Fase 4).

## D-026 · Salida sin devolver gafete
La salida exige indicar si se devolvió el gafete. Si no, la salida se registra (la persona
ya se fue), el gafete pasa a `LOST` y se genera alerta `BADGE_NOT_RETURNED` (media). El
gafete regresa a servicio desde el catálogo de gafetes.

## D-027 · Pre-registro con QR
El QR contiene `SCA-VISITA:<token>` (128 bits aleatorios, sin datos personales). Se acepta
desde 2 h antes del inicio hasta el fin de la cita y solo una vez (pasa a `ARRIVED`). El
correo con el QR se envía si hay `SMTP_HOST`; sin él se escribe en el log del servidor.
Los correos de demo (`*.example.mx`) nunca se envían. El anfitrión es el empleado ligado al
usuario, salvo con permiso `visit.preregister.any` (seguridad/recepción).

## D-028 · Un registro abierto por persona externa
Se añade el índice parcial `access_records_open_person_key` (persona con registro `OPEN`
o `EXIT_BLOCKED`), análogo al de empleados (D-021), para impedir entradas dobles aun con
dos tabletas simultáneas. La versión del aviso de privacidad aceptada se guarda en
`AccessRecord.privacyNoticeVersion`.

## D-029 · Un registro abierto por unidad (vehículos, utilitarios y carga)
Índices parciales creados a mano (migración `20261214055215_cargo_block_reason_open_indexes`):
`utility_trips_open_vehicle_key` (un viaje abierto por utilitario),
`cargo_access_open_entry_trailer_key` (un remolque no puede estar en dos unidades abiertas) y
`cargo_access_open_tractor_economic_key` (transportista + económico del tracto). Las placas se
validan además en el servicio contra vehículos ligeros y tractos abiertos; el intento de
segunda entrada genera alerta `DUPLICATE_ENTRY` (alta). Placas, sellos y licencias se guardan
normalizados (solo `A-Z0-9`).

## D-030 · Semántica de sellos (entrada, carga y salida)
- **Entrada:** si la unidad llega cargada con un embarque que tiene sellos documentados y no
  coinciden, la unidad **sí ingresa** (no se puede dejar el remolque en la calle) pero queda
  `EXIT_BLOCKED` con alerta `SEAL_MISMATCH` crítica desde la entrada.
- **Carga (andén):** en un movimiento *Carga* el guardia registra los sellos colocados al
  liberar el andén; pasan a ser los sellos documentados del embarque.
- **Salida:** se esperan los de carga; si no hubo, los de entrada (unidad que entró cargada y
  no se descargó); si engancha un remolque del patio, los que ese remolque dejó. Una carga que
  sale cargada sin sellos de andén se bloquea.
- Al guardia **no se le muestran los números esperados**, solo cuántos son: debe leerlos del
  sello físico. El motivo del bloqueo dice cuántos faltan y cuáles capturó de más; los números
  esperados quedan en la alerta y en la auditoría.

## D-031 · Liberación de salida bloqueada
Solo un usuario con permiso `seal.release` (supervisor), **presente en caseta** con usuario,
contraseña (y 2FA si lo tiene) y justificación de al menos 10 caracteres. Se crea una
`ExceptionAuthorization` tipo `SEAL_RELEASE`, las alertas abiertas de la unidad pasan a
`RESOLVED` y la auditoría registra `EXIT_BLOCKED` y `EXIT_RELEASED`. Reintentar la salida
bloqueada no duplica sellos ni alertas. La liberación remota desde *Alertas* se describe en D-037.

## D-032 · Inspección de 17 puntos
Obligatoria a la entrada de toda unidad y a la salida cuando sale cargada. Cada punto con
hallazgo exige descripción y foto. Inspección de entrada rechazada ⇒ la unidad **no ingresa**
(`DENIED`, alerta `INSPECTION_REJECTED`). Inspección de salida rechazada ⇒ salida bloqueada
(liberable por supervisor como en D-031).

## D-033 · Drop & hook y patio
El patio contiene solo remolques que **quedaron** en el sitio (`YardStay` `IN_YARD`, y
`Trailer.yardStatus`). Al salir, el tracto elige: mismo remolque, dejarlo y salir solo, o
dejarlo y enganchar otro del patio. Los remolques enganchados a un tracto que sigue dentro
se ven en «Unidades dentro», no en el patio. El tiempo en patio se cuenta desde que se dejó.

## D-034 · Vehículos ligeros, ocupantes y utilitarios
- Conductor y acompañantes se eligen: los **empleados** se registran automáticamente (con
  revisión de lista restringida) al entrar con el vehículo; los **externos** deben estar ya
  registrados como personas (gafete, foto y firma) y solo se ligan al vehículo. A la salida se
  cierran junto con el vehículo los ocupantes sin gafete ni pertenencias por verificar.
- Foto obligatoria salvo vehículos de empleado. La lista restringida aplica por placas.
- Los utilitarios de la empresa no generan registro de persona: el viaje guarda responsable,
  destino, autorización, km y combustible de salida y regreso. Un regreso tardío o una salida
  fuera del horario del sitio genera alerta `UTILITY_OVERDUE` (en `details.reason`).
- La transportista puede capturarse como texto libre si no está en el catálogo (se guarda
  en `carrierSnapshot`, sin crear empresa).

## D-035 · Tiempo real con PostgreSQL LISTEN/NOTIFY + SSE
Cada `writeAudit()` emite `pg_notify('sca_events', {acción, entidad, id})` **dentro de la
misma transacción**: el aviso sale solo si el cambio se confirma, y toda acción auditada
(entradas, salidas, sellos, alertas, evacuación, turno) llega al monitor sin código extra.
`src/lib/realtime/bus.ts` mantiene una conexión `pg` dedicada que escucha, resuelve el sitio
de cada entidad (con caché) y reparte a los suscriptores; se reconecta sola y emite `RESYNC`.
El navegador abre `GET /api/live?sitios=…` (SSE, filtrado por el alcance del usuario) y, al
recibir un cambio, pide `GET /api/monitor` completo con 200 ms de agrupamiento (y cada 30 s
como respaldo). Se prefirió a Redis pub/sub porque no agrega una pieza más en la ruta crítica
y garantiza que no se publique nada que luego se revierta. Medido: clic en caseta → monitor
del supervisor actualizado en ~0.45 s en el build de producción (criterio: < 2 s).
Con varias instancias, cada una escucha a PostgreSQL, así que no requiere cambios.

## D-036 · Programador interno en lugar de BullMQ (por ahora)
`src/instrumentation.ts` arranca, solo en el runtime Node, dos temporizadores que llaman por
HTTP a `/api/tareas/avisos` (cada 10 s) y `/api/tareas/alertas` (cada 60 s). Las rutas exigen
el encabezado `x-sca-task` (derivado de `AUTH_SECRET`) y toman un candado Redis `SET NX PX`,
así que con varias instancias solo una ejecuta cada ciclo. Se llama por HTTP para no empaquetar
código de servidor (Prisma, Argon2) en `instrumentation`. `SCA_SCHEDULER=off` lo desactiva y
`SCA_INTERNAL_URL` cambia la URL base. BullMQ se reserva para reportes programados (Fase 5).

## D-037 · Liberación remota de salida bloqueada
Desde el detalle de la alerta (`/alertas/[id]`), un usuario con `seal.release` captura una
justificación (≥ 10 caracteres). Se crea la `ExceptionAuthorization` `SEAL_RELEASE`, se guarda
en `CargoAccess.releaseAuthorizationId`, las alertas de la unidad pasan a «En atención» y se
audita `EXIT_RELEASE_REMOTE`. La caseta ve «Salida liberada a distancia» y registra la salida
sin credenciales; al registrarla se resuelven las alertas, el supervisor que liberó queda como
autorizante y se limpia `releaseAuthorizationId`. La liberación presencial (D-031) sigue igual.
Una alerta de sello o inspección **no se puede resolver** mientras la unidad siga bloqueada.
El límite de intentos de autorización (5 en 15 min) cuenta solo fallos seguidos: una
autorización correcta reinicia el contador.

## D-038 · Alertas: generación, aviso y atención
- En caseta (transaccional): lista restringida, sellos, entrada duplicada / salida sin entrada,
  inspección rechazada, gafete no devuelto, fuera de horario, utilitario fuera de horario.
- Revisión periódica (`runAlertSweeps`, cada minuto, idempotente): sobreestancia (personas por
  regla de su tipo, vehículos y tractos; «cerca del límite» = MEDIA, «excedida» = ALTA, una
  alerta por nivel), visitante sin anfitrión confirmado tras `alerts.visitorHostMinutes` (MEDIA),
  utilitario sin regresar a la hora estimada (MEDIA) y documento que venció con la persona
  dentro (ALTA).
- Aviso (`dispatchAlerts`, cada 10 s): cada alerta con `notifiedAt` nulo se reclama una vez y
  genera notificación en la app a quienes tienen `alerts.manage` en el sitio, y correo si su
  severidad ≥ `alerts.emailMinSeverity` (ALTA por defecto) a esos usuarios más
  `alerts.emailRecipients`. Los correos `*.example.mx` del seed nunca se envían.
- Atención: «Atender» registra quién y cuándo; «Resolver» exige descripción (≥ 5 caracteres).
  Todo queda en auditoría. El monitor suena (Web Audio) con alertas nuevas si el usuario
  activó el sonido (se recuerda por dispositivo).

## D-039 · Evacuación y pase de lista
La lista es una **foto** de los registros abiertos del sitio al iniciar (personas, choferes y
ocupantes), una evacuación activa por sitio (candado consultivo); iniciarla de nuevo abre la
misma. Se puede iniciar desde el monitor o desde la caseta (`muster.run`, que tiene el
guardia). En tableta: Presente / No localizado / deshacer, búsqueda y filtros, sincronizado en
vivo entre dispositivos. Quien salió por caseta después de iniciar aparece como «Salió». Quien
entró después se ofrece para agregarse. Imprimible (CSS de impresión) y en PDF (pdfkit,
Helvetica, carta). Al cerrar se guardan notas y la lista queda como reporte histórico.

## D-040 · Novedades y entrega de turno
Las novedades (`ShiftLogEntry`) llevan texto y hasta 3 fotos (`LOG_PHOTO`). La entrega cubre
desde la última entrega de **la caseta** (máximo 12 h atrás): movimientos de esa caseta,
personas/vehículos/carga/patio dentro del sitio, gafetes asignados y no devueltos, alertas sin
resolver y novedades. Firma quien entrega y quien recibe; quien recibe se identifica con su
usuario y contraseña (y 2FA si lo tiene) en la misma tableta, debe tener `shift.handover` en
el sitio y no puede ser la misma persona. El resumen se congela en `ShiftHandover.summary`;
el turno (`Shift`) se asigna con el horario vigente 30 min antes (se entrega al terminar).

## D-041 · Sin bloqueo por horario de turno del oficial
No se impide registrar fuera del horario de turno: en operación real hay dobles turnos y
coberturas, y bloquear la caseta es peor que registrar. El control queda en la entrega de turno
firmada y en la auditoría. Si se requiere, se puede agregar como alerta en una fase posterior.

## D-042 · Monitor de pared
El monitor respeta la inactividad del rol (se cierra la sesión). Para una pantalla de pared
se recomienda un rol dedicado con `monitor.view` y tiempo de inactividad amplio; la conexión
SSE y el sondeo cada 30 s mantienen los datos aunque nadie interactúe.

## D-043 · Analítica con SQL agregado en la zona del sitio
El dashboard (`src/lib/analytics`) agrega con SQL directo (`$queryRaw` + `Prisma.sql`, sin
interpolar texto) sobre las tablas operativas, sin tablas de resumen: con los índices actuales
30 días de los 4 sitios demo responden en ~300 ms. Día, hora y día de la semana se calculan con
`AT TIME ZONE s.timezone` del sitio de cada registro; el rango de fechas filtra primero con un
margen UTC (usa índices) y luego por fecha local exacta. Rango máximo 366 días; granularidad
automática (día ≤ 45 días, semana ≤ 120, mes). Si el volumen crece, el siguiente paso es una vista
materializada diaria por sitio/caseta, sin cambiar la interfaz.

## D-044 · Filtros que no aplican se ignoran
Cada conjunto (personas, vehículos ligeros, carga, alertas, patio) aplica solo los filtros que
tiene: tipo de persona y empresa a personas, tipo de vehículo a vehículos, empresa
transportista y operación a carga y patio, caseta y turno donde existe caseta/hora. Así un filtro
de «Visitante» no deja la sección de carga en cero. La barra de filtros lo dice explícitamente.
El turno se filtra por **nombre** (Matutino/Vespertino/Nocturno) con su horario de cada sitio,
incluidos turnos que cruzan medianoche.

## D-045 · Drill-down con las mismas condiciones
El listado de detalle (`/analitica/detalle`) usa el mismo constructor `where()` que las gráficas,
más los parámetros de drill-down (hora, día, permanencia, guardia, estatus, movimiento, tipo de
alerta, atendida, sin inspección, gafete no devuelto). Los indicadores de accesos excluyen los
rechazos (`DENIED`); los listados los incluyen (se filtran con «Estatus: Negado»). Cada fila
lleva al detalle del registro con sus evidencias (URLs firmadas, D-023).

## D-046 · Exportación a Excel y PDF
Excel con exceljs (hoja «Resumen» con filtros, indicadores, cumplimiento y ciclo, y una hoja por
tabla con encabezado fijo y autofiltro); PDF con pdfkit (tablas con barras en línea, sin
imágenes de gráficas). Requieren `analytics.view` + `reports.export`, se auditan como `EXPORT` con
el filtro y respetan el alcance de sitios. Límite: 20 000 renglones en Excel y 5 000 en PDF
(el archivo indica si se truncó). Gráficas con Apache ECharts (importación modular, canvas) con
vista de tabla y clic para drill-down.

## D-047 · Reportes programados con BullMQ
`ScheduledReport` guarda frecuencia, hora local y zona (la del sitio del filtro), formato,
destinatarios y solo los filtros base. El programador interno (D-036) llama cada minuto a
`/api/tareas/reportes`: reclama los vencidos avanzando `nextRunAt` con un `updateMany`
condicional (una sola instancia gana) y encola en BullMQ (`sca-reports`, jobId reporte+hora,
3 intentos con espera exponencial). El trabajador corre en el proceso del servidor; sin Redis se
genera en línea. Periodo: diario = ayer, semanal = lunes a domingo anteriores, mensual = mes
anterior (zona del reporte). Se genera con los permisos **vigentes** de quien lo creó: si ya no
tiene `analytics.view` + `reports.export` o está inactivo, queda en error sin reintentos. Los
dominios reservados (`example.*`, `.test`) nunca se envían (datos demo). Cada envío se audita.
Solo el creador administra sus reportes, salvo roles de alcance organizacional.

## D-048 · Caseta sin conexión (PWA)
La caseta es una PWA instalable (`src/app/manifest.ts`, `public/sw.js`). El service worker solo se
registra en producción (o con `NEXT_PUBLIC_SW_DEV=1`): páginas de caseta *network-first* con copia
en caché (`sca-pages-v2`, precargada al iniciar sesión junto con sus `/_next/static`), estáticos
*cache-first* y `offline.html` como respaldo. Al cerrar sesión se borra la caché de páginas.
Sin conexión se encolan en IndexedDB (`sca-offline`) solo **entradas y salidas de personas**
(empleado por gafete, externo con fotos/firma como data URL, salida de registro conocido); los
vehículos, la carga y la evacuación requieren conexión porque dependen de validaciones vivas
(sellos, patio) que no se pueden resolver después. La cola se envía en orden a
`/api/caseta/sync` al reconectar y cada 30 s; es **idempotente** por `clientId` (entrada) y
`exitClientId` (salida). Se conserva la hora real de captura (`capturedAt`, máx. 72 h de
antigüedad y 5 min en el futuro); la salida nunca queda antes de la entrada. Solo quien capturó
puede sincronizar (401 deja pendiente hasta iniciar sesión; otro usuario → 409). Las reglas se
aplican al sincronizar con los datos vigentes: si la persona estaba en lista restringida o con
documento vencido, el registro **se guarda igual** (la persona ya entró) con alerta CRÍTICA/ALTA
para localizarla; si el gafete ya estaba asignado, entra sin gafete y alerta MEDIA. Los rechazos
definitivos quedan como *conflicto* en *Pendientes* para que el guardia reintente o descarte.

## D-049 · Retención automática de datos personales
Tarea `retencion` cada hora (D-036) con plazos en *Configuración*: fotos de identificación de
visitantes 90 días, fotografías de visitantes 365 días, registros de acceso 5 años. Las evidencias
vencidas se borran del almacenamiento y se marcan `purgedAt` (la fila queda como constancia); los
registros vencidos se anonimizan (no se borran, conservan la estadística). Las fotos de
identificación aplican a toda persona externa y las fotografías solo a visitantes sin acceso
vigente; ningún registro abierto se toca. Lotes de 500. Se audita `PURGE` solo cuando hubo
cambios.

## D-050 · Derechos ARCO y bitácora inmutable
*Privacidad (ARCO)* (`privacy.manage`): **acceso** = exportación JSON de los datos del titular
(auditada como `EXPORT`); **cancelación/oposición** = anonimización (nombre «Persona
anonimizada», identificación, contacto, fotos y snapshots de sus registros), con folio y motivo,
auditada como `ANONYMIZE`. Se rechaza si la persona está dentro del sitio o en la lista
restringida vigente (interés legítimo de seguridad). La bitácora de auditoría **no** se altera:
es evidencia legal y está encadenada por hash (D-006); por eso `redact()` evita guardar
imágenes y secretos en ella desde el origen.

## D-051 · Enmiendas de registros cerrados con doble control
Los registros cerrados no se editan. Se solicita una enmienda de campos acotados (`entryAt`,
`exitAt`, `badgeReturned`, `companySnapshot`, `notes`) con justificación; la revisa **otro**
usuario con `record.edit.closed`. Al aprobar se verifica que los valores `from` sigan vigentes
(si el registro cambió, se rechaza), se aplica en transacción, se ajusta el estado del gafete y se
audita (`AMEND_REQUEST`, `AMEND`, `AMEND_REJECT`) con antes/después.

## D-052 · CSRF y pruebas E2E
Las Server Actions ya validan el origen (Next.js). El único `POST` propio con cookie de sesión,
`/api/caseta/sync`, verifica `Origin`/`Sec-Fetch-Site` (`isSameOrigin`). `/api/tareas/*` usa
token interno. Las pruebas E2E (Playwright, `tests/e2e`) corren contra el build de producción
con la BD de demo, cámara simulada de Chromium y un solo *worker* (comparten datos); el recorrido
sin conexión usa `context.setOffline()` y se omite si no hay service worker.

## D-053 · Respaldos automáticos
Servicio `backup` en docker compose (imagen `postgres:16-alpine`): `pg_dump --format=custom` cada
24 h al volumen `respaldos`, retención de 14 días, escritura atómica (`.tmp` → `mv`). Scripts
`respaldo.sh` (BD + evidencias a `./respaldos/`) y `restaurar.sh` (`pg_restore --clean
--single-transaction`, con confirmación). La copia fuera del servidor es responsabilidad de TI
(documentado en el README); se probó la restauración (mismos conteos y triggers).

## D-054 · Arranque de producción sin datos de demo
`npm run db:bootstrap` (`prisma/bootstrap.ts`) crea, si faltan, la organización, permisos, roles
del sistema, catálogos que el código necesita (tipos de movimiento y operación) y catálogos base, y
el primer superadministrador con `ADMIN_USERNAME`/`ADMIN_EMAIL`/`ADMIN_PASSWORD` (valida la
política de contraseñas; queda en auditoría). Es idempotente: en actualizaciones agrega los
permisos nuevos al Superadministrador sin tocar roles personalizados.

## D-055 · Producción en AWS México con celdas por cliente y roles por base de datos
Opción principal: AWS `mx-central-1` (ECS Fargate, RDS PostgreSQL Multi-AZ compartida, Valkey, S3,
SES, Secrets Manager) detrás de Cloudflare Pro; una "celda" por cliente con base, roles, llave KMS,
bucket, Valkey y secretos propios (`docs/despliegue/ARQUITECTURA.md`). Como los roles de PostgreSQL
son globales en la instancia, cada base usa `<base>_app`, `<base>_readonly` y `<base>_backup`; la
migración `20261216180000_per_database_roles` agrega `sca_role(kind)` y reaplica los privilegios.
**Regla:** migración nueva que otorgue o quite privilegios usa `sca_role('app'|'readonly'|'backup')`
con `format('… %I', sca_role('app'))`, no el nombre fijo. En la base `sca` los nombres no cambian.
Ajustes de la app para AWS: S3 sin llaves estáticas usa el rol de tarea (`src/lib/storage-s3-config.ts`,
`S3_FORCE_PATH_STYLE=false`), `SCA_MIGRATE_ONLY=true` para la tarea de migración, identidad age de
prueba por variable (`BACKUP_RESTORE_IDENTITY`) y `BACKUP_PG_DUMP_ROW_SECURITY=true` cuando el rol de
respaldo no puede tener BYPASSRLS (RDS). Opción económica y servidores del cliente: el mismo compose
con Ansible (`infra/ansible`); Caddy acepta ajustes por instalación en `deploy/caddy.d/*.caddy`.

## D-056 · Tiempo real de la configuración por el SSE existente
La configuración viaja del servidor a la tableta por `/api/live` (SSE + `LISTEN/NOTIFY`), evento `CONFIG`;
no se agrega WebSocket (otro canal, otro método en el borde SEC-031, otra superficie). La tableta repinta
en < 2 s y guarda copia en IndexedDB (`sca-config`) para decidir qué se puede encolar sin conexión.

## D-057 · Módulos ≠ permisos
El registro de módulos (`src/lib/modules/registry.ts`) es la fuente de verdad en código y se refleja en la BD
(`modules`); los permisos siguen siendo RBAC. Una acción está disponible si el rol tiene el permiso **y** el
módulo/acción está activo en la cadena Plataforma → Organización → Sitio → Caseta → Rol → Usuario. Un nivel
inferior no reactiva lo que apagó uno superior; el nivel Rol solo restringe y el nivel Usuario solo devuelve lo
que restringió su rol. Toda operación de caseta llama a `assertCheckpointActions`/`assertSiteActions`.

## D-058 · Campos personalizados en JSONB versionado
Columnas `customFields jsonb` + `customFieldsVersion` en `access_records`, `cargo_access`, `vehicle_access` y
`utility_trips`, con índice GIN `jsonb_path_ops`. Definiciones en `custom_field_definitions` (clave y entidad
inmutables; tipo y marca de dato personal inmutables con valores capturados; versión que sube en cada cambio) y
vinculaciones en `custom_field_bindings` (organización / sitio / caseta, misma herencia que los módulos, RLS por
sitio). Validación en el servidor (también en la sincronización, sin exigir obligatorios nuevos); datos
personales cifrados con `encryptField("custom:<clave>")`, enmascarados al mostrar, entregados en ARCO y puestos
en `null` al anonimizar (el trigger de registros cerrados solo permite eso). Búsqueda exacta por `@>` solo en
campos no personales. Se prefirió JSONB a una tabla EAV: una lectura por registro, sin joins, e índice GIN.

## D-059 · Caché por versión global de configuración
`config_versions` (fila única) + `sca:cfg:version` en Redis; las filas vigentes se guardan por versión en Redis
(`sca:cfg:settings:<versión>`) y en memoria del proceso. Horario y vigencia se evalúan al momento (función pura),
así el paso del tiempo no invalida nada. Sin Redis se lee de la BD; nunca se falla abierto. Medición en
`tests/integration/config-performance.test.ts` (objetivo < 100 ms; p95 en memoria 0.3 ms, Redis 8 ms, BD 6 ms
con los datos de demo).

## D-060 · Qué enums se vuelven catálogos
Los enums de **comportamiento** (reglas de negocio: `PersonType`, `VehicleCategory`, comportamiento del
movimiento) y de **estado** se quedan en código; los de **clasificación** (tipo de remolque, sello, documento,
empresa, gafete, zona) se reflejan en catálogos de sistema con `systemCode` protegido por trigger, que controlan
etiqueta, orden y disponibilidad. Los tipos de movimiento nuevos eligen un `behavior` existente.

## D-061 · Catálogos existentes tipados, nuevos dinámicos
Los catálogos con tabla propia conservan su tabla y ganan `sortOrder`, alcance por sitio, baja lógica forzosa,
disponibilidad por sitio/caseta (`catalog_restrictions`) y Excel. Los catálogos creados sin código usan
`custom_catalogs` / `custom_catalog_fields` / `custom_catalog_values` (jerarquía, campos validados, RLS, sin
DELETE). Crear catálogos y campos: `config.build` (solo Superadministrador); valores: `config.manage` en sus sitios.

## D-062 · Sin conexión se valida con la configuración de la hora de captura
`/api/caseta/sync` reconstruye la configuración vigente en `capturedAt` desde el historial inmutable
`config_changes` y valida contra ella; los catálogos y campos ofrecidos al capturar no se vuelven a exigir. Así un
cambio posterior no invalida lo que el oficial capturó legítimamente sin red.

## D-063 · Identidad visual SCA by IN-HSE Solutions
- **Fuente:** kit de marca (paleta, Poppins, isologos e íconos). Logotipos en `public/brand/`, íconos PWA en `public/icons/`,
  PNG para PDF en `public/brand/pdf/`. Poppins se sirve desde el propio origen (`@fontsource/poppins`, OFL) porque la CSP
  solo permite `font-src 'self'`; los PDF usan Helvetica (respaldo oficial del manual).
- **Contraste:** blanco sobre Verde Acceso (#14B8A6) da ~2.5:1 y no cumple AA. En modo claro los botones y enlaces van en
  Navy SCA (#1F2E6E, 11:1) y el verde se usa para foco, selección, acentos y estados autorizados (`success` en un turquesa
  oscuro #0F766E que sí cumple con texto blanco). En modo oscuro el primario es el verde con texto Navy Noche (~6:1) y
  `success` es un verde más puro para no confundirse con el primario en los botones grandes de caseta.
- **Barra lateral:** Navy Noche con el isologo blanco en ambos temas. El degradado Aqua→Navy solo aparece en el isotipo
  y los íconos de la app, nunca en fondos ni textos (regla del manual).
- **Gráficas:** se conserva la paleta categórica validada para daltonismo de `analitica/dashboard-view.tsx`; los colores de
  marca no tienen suficiente separación entre sí para series.
- **Isologo en pantalla:** el respaldo «BY IN-HSE SOLUTIONS» de los archivos del kit mide ~2 % del alto y a tamaños de
  interfaz queda en 3–4 px (ilegible). `<BrandLogo>` arma el mismo isologo con el isotipo y el logotipo «SCA» en SVG
  (`public/brand/ui/`) y el respaldo como texto real en Poppins Medium, mayúsculas, tracking 0.28em, mínimo 8.5 px.
  El PNG de los PDF (`public/brand/pdf/`) se generó con esa misma composición. Los archivos originales del kit quedan en
  `public/brand/` para usos grandes.
- Colores de marca en Tailwind como `brand.*` (solo para superficies de marca); la UI usa los tokens semánticos de `globals.css`.

## D-064 · Patio pensión y llamadas a andén
Diseño completo en `docs/PATIO_PENSION.md`.
- **Fuera del perímetro:** el patio pensión es una caseta propia (`cp_mxl_c4` en el demo) que registra la llegada completa
  (chofer con foto, licencia cifrada, transportista, tracto/remolque, movimiento, embarque, sellos con foto) **sin** la inspección
  de 17 puntos y **sin** registro de acceso: las personas en pensión no entran al pase de lista de evacuación de la planta.
- **Tablas propias:** `pension_stays`, `pension_seals` (inmutable, trigger `sca_immutable_row`) y `dock_calls`, todas con RLS
  `site_scope` + FORCE. Índices parciales: un tracto abierto por sitio y una llamada activa por estancia.
- **Llamada:** Embarques (rol `SHIPPING`, `dockcall.request`, MFA obligatorio) llama desde `/embarques` con prioridad y nota; si el
  andén está ocupado o ya llamado debe confirmar. Cambiar de andén regresa la llamada a «pendiente» (el guardia debe avisar otra vez).
- **Caseta pensión:** ve las llamadas en vivo (SSE, urgentes primero, aviso sonoro), marca «Avisé al operador» y da salida
  (estancia `DEPARTED_TO_PLANT`, llamada `EN_ROUTE`).
- **Caseta de carga:** la entrada se prellena desde la llamada (`?llamada=`), excepto los sellos: el guardia los captura a ciegas y se
  comparan con los registrados en pensión (D-030); si no coinciden, salida bloqueada y alerta `SEAL_MISMATCH` con fuente `PENSION`.
  El andén queda fijo al de la llamada y las placas deben coincidir (normalizadas). Al registrar, la llamada pasa a `ATTENDED`.
- **Alertas por tiempo:** `DOCK_CALL_OVERDUE` una sola vez por fase (sin aviso al operador y sin entrar por carga); los minutos son
  ajustes **globales**, no por sitio, para no agregar una capa de configuración por sitio que hoy no existe en `settings`.
- **Módulos:** `pension.entry`, `pension.seals` (obligatorio si `pension.entry`), `pension.calls`, `pension.exit` por caseta y
  `dock_calls.view` / `dock_calls.request` por sitio; todos apagados por defecto.
