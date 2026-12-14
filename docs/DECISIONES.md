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
peticiones HTTP normales. (Se implementa en la Fase 4.)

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
oficial no se valida al registrar; el control de turnos y cierre llega en la Fase 4.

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
bloqueada no duplica sellos ni alertas. La liberación remota desde el monitor es Fase 4.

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
