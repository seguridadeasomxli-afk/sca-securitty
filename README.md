# SCA · Sistema de Vigilancia y Control de Accesos

Sistema web para el control de accesos en instalaciones logísticas e industriales con
varios sitios y casetas: personas, vehículos ligeros, transporte de carga (sellos,
inspección CTPAT de 17 puntos, patio), alertas, analítica y bitácora de auditoría inmutable.

> Estado: **las 6 fases están terminadas.** Plan y estructura en [`CLAUDE.md`](CLAUDE.md),
> modelo de datos en [`docs/ERD.md`](docs/ERD.md), decisiones en
> [`docs/DECISIONES.md`](docs/DECISIONES.md).

| Documento | Para quién |
|---|---|
| [`docs/MANUAL_CASETA.md`](docs/MANUAL_CASETA.md) | Oficiales de caseta (guía rápida) |
| [`docs/MANUAL_ADMIN.md`](docs/MANUAL_ADMIN.md) | Administradores y supervisores |
| [`docs/openapi.yaml`](docs/openapi.yaml) | Integradores: endpoints HTTP (OpenAPI 3.1) |
| [Despliegue en producción](#despliegue-en-producción) · [Respaldos](#respaldos) | Sistemas / TI |

## Requisitos
- Node.js 20+ y npm
- Docker y Docker Compose (PostgreSQL 16, Redis 7)

## Inicio más fácil (script)
Con Docker Desktop abierto y Node.js 20+ instalados, desde la carpeta del proyecto:
```bash
bash scripts/iniciar-demo.sh
```
Crea `.env` con secretos nuevos, levanta PostgreSQL y Redis, instala dependencias,
migra, carga el seed y arranca en http://localhost:3000. Funciona en Git Bash (Windows),
macOS y Linux.

## Inicio rápido (desarrollo)
```bash
cp .env.example .env   # luego generar AUTH_SECRET y ENCRYPTION_KEY (ver abajo)
docker compose up -d postgres redis
npm install
npm run db:deploy      # aplica migraciones
npm run db:seed        # 90 días de datos de demo (~30 s)
npm run dev            # http://localhost:3000
```

Generar secretos:
```bash
openssl rand -base64 32   # AUTH_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY (32 bytes, cifra secretos TOTP y datos personales)
```

## Stack completo en Docker (demo)
```bash
cp .env.example .env      # y genera AUTH_SECRET / ENCRYPTION_KEY
docker compose up --build -d
docker compose --profile tools run --rm tools npm run db:seed   # seed de demo
```
Abre http://localhost:3000. El contenedor `app` aplica las migraciones al arrancar
(`prisma migrate deploy`) y sirve el build de producción (con service worker y modo sin
conexión). Las fotos y firmas se guardan en el volumen `evidencias` (D-023) y el servicio
`backup` respalda la BD cada 24 h (ver [Respaldos](#respaldos)).

## Variables de entorno
Ver [`.env.example`](.env.example). Las principales:

| Variable | Uso |
|---|---|
| `DATABASE_URL` | PostgreSQL |
| `AUTH_SECRET`, `AUTH_URL`, `AUTH_TRUST_HOST` | Auth.js |
| `ENCRYPTION_KEY` | AES-256-GCM para secretos 2FA |
| `REDIS_URL` | Límite de intentos (si falta, se usa memoria) |
| `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR` | Evidencias en disco (`local`, por defecto) o S3 (`s3`) |
| `S3_*` | Solo con `STORAGE_DRIVER=s3` (cualquier servicio compatible con S3) |
| `SMTP_*` | Correo (QR de citas, avisos). Vacío: los correos solo se escriben en el log |
| `APP_URL` | URL pública (enlaces en correos y QR) |
| `SCA_SCHEDULER` | Programador interno de tareas (`on` por defecto, `off` lo apaga) |
| `BACKUP_INTERVAL_MINUTES`, `BACKUP_KEEP_DAYS`, `BACKUP_AGE_RECIPIENTS`, `BACKUP_S3_*` | Respaldo automático (cada 60 min, 7 días locales, cifrado age, copia inmutable en S3; `security/RESPALDOS.md`) |
| `SEED_RANDOM` | Semilla del generador de demo (determinístico) |

El seed se niega a correr con `NODE_ENV=production` salvo que se defina `SEED_FORCE=1`:
**no cargue datos de demo en producción.**

## Usuarios de demo
Contraseña para todos: **`Demo2026!`**. Todos los datos son ficticios.

**Verificación en dos pasos (obligatoria para Superadministrador, Seguridad, Supervisores y
Auditor, SEC-007).** Tras la contraseña se pide un código de 6 dígitos. En la demo los
usuarios de esos roles comparten un secreto de ejemplo: el código vigente aparece en la propia
pantalla de inicio de sesión (con `SCA_DEMO_HINTS=1`, que `iniciar-demo.sh` deja activado) o
con `npm run demo:codigo`. También puede agregar el secreto `KNBUCRDFNVXTEMBSGZKE6VCQ` a su app
de autenticación. Cada código sirve **una sola vez**; si lo acaba de usar, espere el
siguiente (30 s). Anfitriones solo usan contraseña.

**Oficiales de caseta (SEC-005, D-S15): solo desde una tableta registrada.** Antes de entrar
como `guardia.*` registre su navegador como tableta: entre como el supervisor del sitio (p. ej.
`supervisor.mxl` + código 2FA) → **Administración → Tabletas de caseta** → elija la caseta →
**Registrar esta tableta** → Salir. Después el oficial entra con su contraseña o con el PIN de
demo **`582047`**. Para probar otro sitio, registre otra vez con el supervisor de ese sitio
(cada navegador guarda una tableta; *Olvidarla* la quita).

| Rol | Usuario(s) | Alcance |
|---|---|---|
| Superadministrador | `superadmin` | Todo; roles y configuración |
| Responsable de Seguridad | `seguridad` | Los 4 sitios; catálogos, usuarios, lista restringida |
| Supervisor de turno | `supervisor.mxl`, `supervisor.tij`, `supervisor.ens`, `supervisor.cua` | Su sitio |
| Oficial de caseta | `guardia.<sitio><n>` (33 usuarios, ver abajo) | Su caseta; cierre por inactividad a 15 min |
| Anfitrión | `anfitrion.mxl`, `anfitrion.tij`, `anfitrion.ens`, `anfitrion.cua` | Sus visitas y citas |
| Embarques | `embarques.mxl` (pide TOTP) | Monitor de embarques de Mexicali |
| Auditor | `auditor` | Solo lectura, todos los sitios |

Oficiales de caseta — en cada caseta, el primer número es del turno matutino
(06–14 h), el segundo vespertino (14–22 h) y el tercero nocturno (22–06 h):

| Sitio | Caseta 1 | Caseta 2 | Caseta 3 |
|---|---|---|---|
| Mexicali (MXL) | Peatonal: `guardia.mxl1–3` | Vehicular: `guardia.mxl4–6` | Carga: `guardia.mxl7–9` |
| Mexicali (MXL) · Caseta 4 | Patio pensión: `guardia.mxl10–12` | — | — |
| Tijuana (TIJ) | Principal: `guardia.tij1–3` | Entrada de carga: `guardia.tij4–6` | Salida de carga: `guardia.tij7–9` |
| Ensenada (ENS) | Principal: `guardia.ens1–3` | Carga: `guardia.ens4–6` | — |
| Cuautitlán (CUA) | Peatonal y vehicular: `guardia.cua1–3` | Entrada de carga: `guardia.cua4–6` | Salida de carga: `guardia.cua7–9` |

Los intentos fallidos aplican una espera creciente (ver
[manual de administración](docs/MANUAL_ADMIN.md)). En **Mi perfil y seguridad** cada quien
administra su app de autenticación, sus passkeys (huella, rostro o llave FIDO2) y sus códigos
de recuperación.

## Probar la caseta de personas (Fase 2)
Todo en Mexicali; contraseña `Demo2026!`. Pensado para tableta (también funciona en PC).

1. **Empleado (2 toques):** entra como `guardia.mxl1` → *Entrada* → escribe `MXL-0001`
   (o escanea su gafete) → *Registrar entrada*. Repite y verás *Registrar salida*.
2. **Visitante:** *Entrada* → *Visitante / contratista / proveedor*. Toma foto, foto de la
   identificación y firma; elige anfitrión y un gafete disponible. Al salir, la caseta pide
   confirmar la devolución del gafete y las pertenencias declaradas.
3. **Lista restringida (bloqueo):** registra a un visitante con identificación
   `ZCWTBC91596061H641` (Jorge Pérez Ibarra). Se niega el acceso y se crea alerta crítica.
4. **Lista restringida (requiere supervisor):** identificación `P700732772`
   (Alejandro Eduardo Flores Ortega). El oficial no puede continuar hasta que un supervisor
   (`supervisor.mxl`) capture sus credenciales y una justificación en la misma pantalla.
5. **Pre-registro con QR:** entra como `anfitrion.mxl` → *Visitas y citas* → *Nueva cita*.
   Se genera el QR (se envía por correo si hay SMTP). En caseta, escanea el QR o busca el
   nombre del visitante: el formulario se llena solo. El anfitrión recibe un aviso en
   *Notificaciones* y confirma la llegada.
6. **Consulta:** `supervisor.mxl` → *Registros de acceso* muestra entradas, salidas,
   negados, evidencias e historial.

La cámara y el lector de QR del navegador requieren **HTTPS**, salvo en `localhost`. Para
probar en una tableta real, publique el sistema con certificado (ver despliegue) o use un
lector de códigos USB/Bluetooth (funciona como teclado).

## Probar vehículos y carga (Fase 3)
Mexicali; contraseña `Demo2026!`.

1. **Vehículo ligero:** `guardia.mxl4` (caseta vehicular) → *Entrada vehículo* → categoría,
   placas (si ya visitó, se autocompleta), conductor (empleado por gafete/número o persona ya
   registrada en la entrada peatonal) y foto. La salida se registra desde *Registrar salida* o
   escribiendo las placas en la búsqueda universal.
2. **Utilitario:** *Entrada vehículo* → *Salida de utilitario* (km, combustible, destino,
   responsable, autorización y hora de regreso). El regreso pide km y combustible; si llega
   tarde se genera alerta.
3. **Carga:** `guardia.mxl7` (caseta de carga) → *Entrada carga*: licencia federal, chofer con
   foto, transportista, tracto, remolque, movimiento (*Carga*), operación, ID de embarque,
   sellos si viene cargada e inspección de 17 puntos (*Marcar pendientes como «Bien»*).
4. **Andén:** en la unidad, asigna andén → *Registrar llegada* → *Liberar de andén* capturando
   2 sellos con foto.
5. **Sello distinto:** *Registrar salida* con un número de sello diferente ⇒ **SALIDA
   BLOQUEADA** y alerta crítica. Las credenciales del guardia no liberan; `supervisor.mxl` con
   su contraseña y justificación sí. Queda en *Registros de acceso → Carga* con sellos,
   fotos, inspecciones, la liberación y el historial de auditoría.
6. **Drop & hook:** al salir elige «Deja remolque y sale solo»; el remolque aparece en *Patio*
   con su tiempo de permanencia. Otro tracto puede engancharlo con «Engancha remolque del patio».

La búsqueda universal de la caseta reconoce placas, económicos, remolques, contenedores e ID
de embarque.

## Probar patio pensión y llamadas a andén
Mexicali; contraseña `Demo2026!`. Detalle en [docs/PATIO_PENSION.md](docs/PATIO_PENSION.md).

1. **Embarques:** `embarques.mxl` + código 2FA (`npm run demo:codigo`) → **Monitor de embarques**. Verás los andenes
   (libres, ocupados, llamados), las unidades en el patio pensión y las que están en planta. Ya hay una llamada urgente
   de demo al Andén 3. Elige otra unidad → *Llamar a andén*, prioridad y nota.
2. **Patio pensión:** `guardia.mxl10` (Caseta 4; la tableta la registra antes `supervisor.mxl`) → *Patio pensión*. La
   llamada aparece en vivo: *Avisé al operador* → *Dar salida de pensión*. *Registrar llegada* da de alta otra unidad
   (sin 17 puntos, con sellos).
3. **Caseta de carga:** `guardia.mxl7` → *En camino desde el patio pensión* → la entrada está prellenada con el andén
   llamado. Captura los sellos que traiga la unidad: si no coinciden con los de la pensión, la salida queda bloqueada.

## Probar tiempo real, alertas, evacuación y turno (Fase 4)
Usa dos ventanas (o dos dispositivos); contraseña `Demo2026!`.

1. **Monitor en vivo:** `supervisor.mxl` → *Monitor en vivo*. Debe decir «En vivo». Activa el
   sonido si quieres oír las alertas nuevas. `seguridad` ve todos los sitios («Todos»).
2. **Criterio de la fase:** en la otra ventana `guardia.mxl7` → *Entrada carga* con remolque,
   «Cargada», 2 sellos con foto e inspección de 17 puntos. Al registrar, el monitor del
   supervisor sube el contador de *Tractos* y muestra la unidad en *Carga* en menos de 2 s.
3. **Alertas y liberación remota:** provoca una salida bloqueada (Fase 3, paso 5). La alerta
   crítica aparece en el monitor; en *Alertas* abre la alerta → *Liberar salida* con
   justificación. La caseta ve «Salida liberada a distancia» y registra la salida sin pedir
   credenciales; la alerta queda resuelta. *Atender* y *Resolver* registran quién y cuándo.
4. **Evacuación:** *Evacuación* (monitor o caseta) → *Iniciar evacuación* → pase de lista con
   *Presente* / *No localizado* (se sincroniza entre tabletas). *Imprimir*, *PDF* y *Cerrar
   evacuación* con notas.
5. **Turno:** en la caseta, *Novedades del turno* (texto y fotos) y *Entrega de turno*: revisa
   el resumen, firma, y quien recibe (p. ej. `guardia.mxl2`) captura su usuario, contraseña y
   firma. La entrega queda imprimible con ambas firmas.

Las alertas por tiempo (sobreestancia, visitante sin anfitrión, utilitario atrasado, documento
vencido) las genera el programador interno cada minuto; los avisos por correo solo salen si
configuras `SMTP_HOST`.

## Probar analítica y reportes (Fase 5)
Entra como `seguridad` (o `auditor`, solo lectura) → *Analítica*.

1. **Filtros (criterio de la fase):** elige sitio, caseta y fechas → *Aplicar*. Los indicadores
   y todas las gráficas cambian; la URL se puede compartir. Turno, tipo de persona, tipo de
   vehículo, empresa y operación también filtran.
2. **Drill-down:** clic en un indicador, una barra, un punto de la tendencia o una celda del mapa
   de calor → listado de registros con esos filtros → clic en un registro → detalle con fotos.
   Cada gráfica tiene *Ver tabla*.
3. **Exportar:** botones *Excel* y *PDF* en el dashboard y en cada listado de detalle.
4. **Reportes programados:** *Programar envío* (toma los filtros actuales) o *Reportes
   programados* → *Nuevo reporte*: frecuencia, hora, formato y destinatarios. *Enviar ahora*
   genera el periodo anterior y lo manda por correo. Sin `SMTP_HOST` solo se registra en la
   consola; los destinatarios `@…example.mx` de la demo nunca se envían.

Comandos de prueba: ver [Pruebas](#pruebas).

## Probar el endurecimiento (Fase 6)
El service worker solo se activa con el **build de producción** (`npm run build && npm start`,
o Docker) y en **HTTPS o `localhost`**. Con `npm run dev` no hay modo sin conexión.

1. **Instalar en tableta:** abre el sistema en Chrome/Edge → *Instalar aplicación* (o en
   Safari → *Agregar a pantalla de inicio*). Abre directo en *Caseta*.
2. **Sin conexión (criterio de la fase):** entra como `guardia.mxl1`, abre *Caseta* y
   *Entrada* con conexión una vez; luego desconecta la red (modo avión, o DevTools → *Network
   → Offline*). El indicador cambia a «Sin conexión». Registra la entrada de `MXL-0001` y de un
   visitante: quedan «guardados en la tableta». En *Pendientes* (clic en el indicador) aparecen.
   Reconecta: en segundos se sincronizan y el contador vuelve a cero. En *Registros de acceso*
   el registro dice «capturado sin conexión, sincronizado …» con la hora real de captura y
   **sin duplicados**, aunque se reenvíe.
3. **Retención y ARCO:** `superadmin` → *Privacidad (ARCO)*: busca un visitante → *Exportar
   datos* (JSON) o *Anonimizar* con folio. *Aplicar retención ahora* purga fotos vencidas según
   *Configuración*.
4. **Enmiendas:** `supervisor.mxl` → *Registros de acceso* → un registro cerrado → *Solicitar
   enmienda* (p. ej. hora de salida). `seguridad` la aprueba; queda en el historial y en la
   auditoría con antes/después.
5. **Auditoría:** `superadmin` → *Auditoría* → *Verificar integridad* (cadena de hashes).

## Pruebas
```bash
npm run typecheck && npm run lint
npm test                    # unitarias (Vitest)
npm run test:integration    # contra la BD con seed (escriben datos; vuelve a sembrar después)
npm run build && npm run test:e2e   # E2E con Playwright (levanta `npm start`; BD con seed)
npm run db:seed             # deja la demo limpia otra vez
```
Para correr los E2E contra otro servidor: `E2E_BASE_URL=https://sca.ejemplo.mx npm run test:e2e`.
Si Playwright no tiene navegador: `npx playwright install chromium`.

### CI de seguridad (GitHub Actions)
Cada PR y cada push a `main` corren `.github/workflows/seguridad.yml` (secretos, Semgrep, dependencias,
lint con eslint-plugin-security, matriz de autorización, integración/seguridad/E2E sobre una BD nueva,
contenedores con Trivy, SBOM y firma Cosign en `main`) y `codeql.yml`; ZAP baseline corre cada noche
(`zap.yml`). Dependabot abre PRs semanales. Para reproducir las pruebas del CI contra una BD vacía:
`PG_SUPERUSER_PASSWORD=… E2E=1 bash scripts/ci-pruebas.sh`. Protección de rama y ajustes del
repositorio: `security/PROTECCION_RAMAS.md`.

## Despliegue en producción

### 1. Servidor
Linux con Docker y Docker Compose, 2 vCPU / 4 GB RAM mínimo por sitio grande (PostgreSQL y
la app pueden ir en el mismo servidor). Un nombre de dominio (p. ej. `sca.su-empresa.mx`).

### 2. Configuración (`.env.prod`)
Producción usa **`docker-compose.prod.yml`** (no el `docker-compose.yml` de desarrollo):
PostgreSQL y Redis quedan en una red interna sin puertos publicados, la app corre con sistema
de archivos de solo lectura y sin capacidades, y solo Caddy publica 80/443 con certificado
automático (SEC-001, D-S09).
```bash
cp deploy/prod.env.example .env.prod
```
- Llene **todos** los valores; genere cada secreto con `openssl rand -base64 32`. El servidor
  **no arranca** con secretos vacíos, de ejemplo o débiles (SEC-002).
- `SCA_DOMAIN`: su dominio, con el DNS apuntando al servidor (Caddy obtiene el certificado).
- Una contraseña distinta por rol de BD: `POSTGRES_PASSWORD` (superusuario, nadie lo usa),
  `DB_OWNER_PASSWORD` (migraciones y respaldos), `DB_APP_PASSWORD` (la aplicación, mínimo
  privilegio), `DB_READONLY_PASSWORD` (consultas) y `REDIS_PASSWORD`.
- Guarde `ENCRYPTION_KEY` en un lugar seguro (bóveda): sin ella no se pueden leer los
  secretos 2FA ni los datos personales cifrados (identificaciones, licencias, teléfonos:
  SEC-013). Al actualizar desde una versión anterior, `db:bootstrap` los cifra en sitio
  (`npm run db:encrypt-fields`).
- `SMTP_*` y, opcionalmente, evidencias en S3 (`STORAGE_DRIVER=s3` y `S3_*`).

### 3. HTTPS
Incluido: el servicio `proxy` (Caddy, `deploy/Caddyfile`) termina TLS, no almacena en búfer el
monitor en vivo y limita el cuerpo de las peticiones. La cámara, el lector QR, la instalación
como app y el modo sin conexión **solo funcionan con HTTPS**. Si usa otro proxy (Nginx):
`proxy_buffering off;` y `proxy_read_timeout 1h;` en `/api/live`, y reenvíe `Host` y
`X-Forwarded-Proto`.

### 4. Primer arranque
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d
```
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod --profile tools run --rm \
  -e ADMIN_USERNAME=admin -e ADMIN_EMAIL=admin@su-empresa.mx -e ADMIN_PASSWORD='Contraseña-Segura-1' \
  tools npm run db:bootstrap
```
Al crear el volumen, `deploy/postgres-init/10-roles.sh` crea los roles `sca_owner`, `sca_app`
y `sca_readonly` (`prisma/sql/roles.sql`). La app migra al arrancar con el rol dueño y después
atiende peticiones con `sca_app`. `db:bootstrap` (D-054) crea roles de la aplicación, permisos,
catálogos base y el primer superadministrador; es idempotente. **No ejecute `db:seed` en
producción** (borra todo y carga datos ficticios; se niega con `NODE_ENV=production`). Después
siga el [manual de administración](docs/MANUAL_ADMIN.md#1-primeros-pasos-en-una-instalación-nueva).

### 5. Actualizar
```bash
git pull
```
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d
```
```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod --profile tools run --rm tools npm run db:bootstrap
```
Haga un respaldo antes. Las tareas de seguridad (verificación de la cadena de la bitácora,
alertas) y las decisiones están en `security/`.

### 6. Varias instancias
La app es sin estado: puede correr varias réplicas detrás del proxy si usan la misma BD, el
mismo Redis y evidencias en S3. Las tareas programadas usan un candado en Redis para correr una
sola vez; con `SCA_SCHEDULER=off` en todas menos una se evita trabajo duplicado. El monitor en
vivo usa `LISTEN/NOTIFY` de PostgreSQL, así que funciona entre réplicas.

### 7. Salud y bitácoras
`GET /api/health` (200 = BD disponible) para el monitoreo. Bitácoras: `docker compose logs app`.

## Respaldos
Guía completa: [`security/RESPALDOS.md`](security/RESPALDOS.md) (SEC-018, D-S26).
- **Automático (producción):** el servicio `backup` respalda la BD **cada hora** con el rol
  `sca_backup`, cifrado con **age** (en el servidor solo llaves públicas), copia a S3 con
  **Object Lock** si se configura, respalda evidencias a diario y **prueba la restauración cada
  mes**. Estado en Administración → Auditoría → *Respaldos*; si algo falla llega una alerta.
- **Manual inmediato** (desarrollo, BD + evidencias a `./respaldos/`): `bash scripts/respaldo.sh`
- **Restaurar:** `docker compose stop app` →
  `bash scripts/restaurar.sh respaldos/sca-….dump.age llave-maestra.txt` → `docker compose start app`.
- **Evidencias:** con `STORAGE_DRIVER=local` las respalda el servicio `backup`; con S3, active el
  versionado y Object Lock del bucket.

## API
Los endpoints HTTP están en [`docs/openapi.yaml`](docs/openapi.yaml) (ábralo en
https://editor.swagger.io o en cualquier visor OpenAPI). Las pantallas usan Server Actions,
que no son una API pública.

## Estructura
Ver [`CLAUDE.md`](CLAUDE.md#estructura).
