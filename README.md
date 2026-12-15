# SCA · Sistema de Vigilancia y Control de Accesos

Sistema web para el control de accesos en instalaciones logísticas e industriales con
varios sitios y casetas: personas, vehículos ligeros, transporte de carga (sellos,
inspección CTPAT de 17 puntos, patio), alertas, analítica y bitácora de auditoría inmutable.

> Estado: **Fase 1 (base)** terminada. Ver el plan por fases en [`CLAUDE.md`](CLAUDE.md),
> el modelo de datos en [`docs/ERD.md`](docs/ERD.md) y las decisiones en
> [`docs/DECISIONES.md`](docs/DECISIONES.md).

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
openssl rand -base64 32   # ENCRYPTION_KEY (32 bytes, cifra los secretos TOTP)
```

## Stack completo en Docker
```bash
docker compose up --build -d
docker compose --profile tools run --rm tools npm run db:seed   # seed de demo
```
El contenedor `app` aplica las migraciones al arrancar (`prisma migrate deploy`).
Las fotos y firmas se guardan en el volumen `evidencias` (D-023).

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
| `SEED_RANDOM` | Semilla del generador de demo (determinístico) |

El seed se niega a correr con `NODE_ENV=production` salvo que se defina `SEED_FORCE=1`:
**no cargue datos de demo en producción.**

## Usuarios de demo
Contraseña para todos: **`Demo2026!`**. Todos los datos son ficticios.

| Rol | Usuario(s) | Alcance |
|---|---|---|
| Superadministrador | `superadmin` | Todo; roles y configuración |
| Responsable de Seguridad | `seguridad` | Los 4 sitios; catálogos, usuarios, lista restringida |
| Supervisor de turno | `supervisor.mxl`, `supervisor.tij`, `supervisor.ens`, `supervisor.cua` | Su sitio |
| Oficial de caseta | `guardia.<sitio><n>` (33 usuarios, ver abajo) | Su caseta; cierre por inactividad a 15 min |
| Anfitrión | `anfitrion.mxl`, `anfitrion.tij`, `anfitrion.ens`, `anfitrion.cua` | Sus visitas y citas |
| Auditor | `auditor` | Solo lectura, todos los sitios |

Oficiales de caseta — en cada caseta, el primer número es del turno matutino
(06–14 h), el segundo vespertino (14–22 h) y el tercero nocturno (22–06 h):

| Sitio | Caseta 1 | Caseta 2 | Caseta 3 |
|---|---|---|---|
| Mexicali (MXL) | Peatonal: `guardia.mxl1–3` | Vehicular: `guardia.mxl4–6` | Carga: `guardia.mxl7–9` |
| Tijuana (TIJ) | Principal: `guardia.tij1–3` | Entrada de carga: `guardia.tij4–6` | Salida de carga: `guardia.tij7–9` |
| Ensenada (ENS) | Principal: `guardia.ens1–3` | Carga: `guardia.ens4–6` | — |
| Cuautitlán (CUA) | Peatonal y vehicular: `guardia.cua1–3` | Entrada de carga: `guardia.cua4–6` | Salida de carga: `guardia.cua7–9` |

Tras 5 intentos fallidos la cuenta se bloquea 15 minutos. El 2FA (TOTP) se activa desde
**Mi perfil y seguridad** (opcional, recomendado para roles administrativos).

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

```bash
npm run typecheck && npm run lint
npm test                    # unitarias (Vitest)
npm run test:integration    # contra la BD con seed: auditoría, índices únicos, entradas/salidas, lista restringida, vehículos y carga, tiempo real, analítica y reportes
npm run db:seed             # las pruebas de integración crean registros; vuelva a sembrar si quiere la demo limpia
```

## Estructura
Ver [`CLAUDE.md`](CLAUDE.md#estructura). Los manuales de caseta y de administración,
la especificación OpenAPI y la guía de despliegue se entregan en la Fase 6.
