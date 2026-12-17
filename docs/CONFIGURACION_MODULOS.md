# Módulos y catálogos configurables — análisis y diseño

> Estado: **implementado** (etapas C1–C8, diciembre de 2026). Decisiones D-056 a D-062 en `docs/DECISIONES.md`.
> Manual de uso con capturas: `docs/MANUAL_CONFIGURACION.md`.
>
> Diferencias con la propuesta original:
> - Enums de clasificación (M4–M5): se hizo la fase de **expansión** (catálogos de sistema con `systemCode`, que
>   controlan etiqueta, orden y disponibilidad, y se validan en carga). La fase de **contracción** (FK en lugar de la
>   columna enum y tabla puente de zonas) queda pendiente como decisión aparte (M6).
> - Campos personalizados: en las entradas de personas, de carga y de vehículos ligeros y en la salida de
>   utilitarios (validación en servidor, detalle, búsqueda en Registros de personas, ARCO). Analítica y columnas en
>   las exportaciones por campo personalizado quedan pendientes.
> - Medición de rendimiento: prueba de integración (§9); la carga k6 de `tests/carga` no cambió.

## 1. Resumen

Hoy el sistema decide **qué puede hacer cada persona** (permisos por rol), pero no **qué existe en cada lugar**.
Si un oficial tiene el permiso `access.entry.create`, ve "Entrada persona" en **todas** las casetas a las que
tiene acceso, aunque la caseta sea solo de carga. La *modalidad* de la caseta (`PEDESTRIAN`, `HEAVY_CARGO`…) solo
cambia la pestaña que se abre primero en Salida: no bloquea nada.

La propuesta agrega una segunda llave, independiente de los permisos:

```
¿Puede hacerlo?  =  permiso del rol (RBAC, ya existe)
                    Y  módulo/acción activo en la cadena  organización → sitio → caseta  (nuevo)
                    Y  no restringido para su rol ni para él como usuario                (nuevo)
                    Y  dentro de vigencia y horario, evaluado a la hora del registro      (nuevo)
```

Todo nace **activo como hoy**: hasta que alguien configure algo, el sistema se comporta exactamente igual.

---

## 2. Inventario del estado actual

### 2.1 Módulos y acciones (implícitos hoy)

No hay un registro de módulos. Lo que existe está repartido entre permisos, rutas y botones:

| Módulo (propuesto) | Dónde vive hoy | Permiso que lo protege | Fijo en |
|---|---|---|---|
| Acceso peatonal | `/caseta/entrada/{empleado,externo}`, `/caseta/salida`, `caseta/actions.ts` (`employeeEntryAction`, `externalEntryAction`, `exitAction`, `employeeExitAction`, `resolveScanAction`) | `access.entry.create`, `access.exit.create` | `caseta/page.tsx` (arreglo `actions`), `PersonType` en el formulario externo |
| Vehículos ligeros | `/caseta/vehiculo`, `vehiculo/actions.ts` (`vehicleEntryAction`, `vehicleExitAction`, `plateCheckAction`) | `vehicle.entry.create` | `VehicleCategory` (enum) |
| Vehículos utilitarios | `/caseta/utilitario/{salida,regreso}`, `utilityDepartureAction`, `utilityReturnAction` | `vehicle.entry.create` (compartido) | `VehicleCategory.COMPANY_UTILITY/COMPANY_PICKUP` |
| Transporte de carga | `/caseta/carga/*`, `carga/actions.ts` (`cargoEntryAction`, `dockActionAction`, `cargoExitAction`) | `cargo.entry.create`, `inspection.create`, `seal.release` | `MovementType.code` (`LOAD`, `UNLOAD`… en `cargo/service.ts` y `cargo/schemas.ts`) |
| Patio (drop & hook) | `/caseta/patio`, `yardLocationAction` | `cargo.entry.create` | — |
| Pre-registro de visitas | `/visitas`, `createVisitAction`, QR firmado en `resolveScanAction` | `visit.preregister(.any)` | — |
| Gafetes | `/gafetes`, asignación dentro de la entrada externa, devolución en la salida | `badges.manage` | `BadgeType`, `BadgeStatus` |
| Lista restringida | `/catalogos/lista-restringida`, verificación en `access/service.ts` | `blacklist.view/manage` | — |
| Monitor en vivo | `/monitor`, `/api/monitor`, `/api/live` (SSE), evacuación `/monitor/evacuacion` | `monitor.view`, `monitor.multisite`, `muster.run` | — |
| Analítica | `/analitica`, `/api/analitica/*`, reportes programados | `analytics.view`, `reports.export`, `reports.schedule` | Secciones fijas personas/vehículos/carga en `analytics/queries.ts` |
| Cierre de turno | `/caseta/turno`, `handoverAction` | `shift.handover` | — |
| Bitácora de novedades | `/caseta/novedades`, `shiftLogAction` | `shift.log` | — |
| Sin conexión (PWA) | `/api/caseta/sync`, `offline/rules.ts` | permiso según `kind` (`employeeEntry`, `employeeExit`, `externalEntry`, `exit`) | `OFFLINE_KINDS` |
| Auditoría, seguridad, sesiones | `writeAudit`, alertas de seguridad | `audit.view` | **Obligatorios** (no desactivables) |

**Puntos de control comunes (buena noticia):** todas las acciones de caseta pasan por
`resolveCheckpoint(user, checkpointId)` (`src/lib/access/service.ts:76`) y la sincronización sin conexión por
`/api/caseta/sync`. Ahí se puede aplicar la regla en el servidor sin tocar cada servicio de dominio.

**Navegación:** `src/components/app/nav.ts` (`NAV_ITEMS`, filtrado solo por permisos) y los botones de
`src/app/(app)/caseta/page.tsx` (hoy se muestran **deshabilitados**; con la propuesta **desaparecen**).

### 2.2 Catálogos existentes

Motor genérico declarativo en `src/lib/catalogs/definitions.ts` (21 catálogos, UI en `/catalogos/[catalog]`):

| Catálogo | Tabla | Alcance hoy | Baja | Valores con lógica en código |
|---|---|---|---|---|
| Sitios, zonas, andenes, casetas, dispositivos, turnos | `sites`, `zones`, `docks`, `checkpoints`, `devices`, `shifts` | por sitio | `deletedAt` / `active` | modalidad/dirección de caseta |
| Empresas, documentos | `companies`, `documents` | global | `deletedAt` | `CompanyType` (`CARRIER`), `DocumentType` (`REPSE`, `IMSS`, `FEDERAL_LICENSE` en vigencias) |
| Empleados, personas, choferes | `employees`, `persons`, `driver_profiles` | sitio / global | `deletedAt` | `PersonType` |
| Vehículos, remolques | `vehicles`, `trailers` | global | `deletedAt` | `VehicleCategory` (`TRACTOR`, `COMPANY_UTILITY`…), `TrailerType` |
| Niveles de acceso | `access_levels` | global | `active` | `allowedZoneTypes ZoneType[]` |
| Gafetes | `badges` | por sitio | `active` | `BadgeType`, `BadgeStatus` |
| Lista restringida | `restricted_entries` | global/sitio | `active` | `RestrictedTarget`, `RestrictionLevel` |
| Tipos de identificación | `identification_types` | global | `active` | — |
| Motivos de visita | `visit_reasons` | global | `active` | — |
| Tipos de movimiento | `movement_types` | global | `active` | **sí**: `LOAD`, `UNLOAD`, `EMPTY`, `TRAILER_SWAP`, `YARD_MOVE` |
| Tipos de operación | `operation_types` | global | `active` | `EXPORT`, `DOMESTIC`, `IMPORT`, `TRANSIT` (analítica) |
| Sobreestancia | `overstay_rules` | por sitio | `active` | — |

Faltan hoy: **orden** (todos ordenan por nombre), **alcance por valor** (sitio/caseta), **disponibilidad por caseta**,
importación/exportación Excel genérica (solo existe la de empleados) y la creación de catálogos nuevos.

### 2.3 Listas fijas en código (enums de Prisma)

| Enum | Naturaleza | Propuesta |
|---|---|---|
| `PersonType`, `VehicleCategory` | **Clase de comportamiento**: cambian reglas (empleado vs. externo, utilitario, tracto) | Se quedan como enum. Se vuelven configurables sus **acciones** (p. ej. "Entrada contratista") y sus **subtipos** (nuevo catálogo "Subtipo de persona", p. ej. "Visitante VIP" que se comporta como `VISITOR`) |
| `TrailerType`, `SealType`, `DocumentType`, `CompanyType`, `BadgeType`, `ZoneType` | **Clasificación** con poca o ninguna lógica | Se migran a catálogos configurables (§6) con `systemCode` protegido para los valores que usa el código |
| `AccessStatus`, `VisitStatus`, `AlertType/Severity/Status`, `SealPhase`, `InspectionPhase/Result`, `YardStatus`, `AmendmentStatus`, `AuthorizationType`, `EvidenceKind`, `MusterCheckStatus`, `BackupRun*`, `SecurityAlertType`, `ReportFrequency`, `CompanyStatus`, `EmployeeStatus`, `BadgeStatus`, `RestrictedTarget/Level`, `DeviceType` | **Máquinas de estado** y controles de seguridad | **No** se vuelven configurables: cambiarlos rompería invariantes (bitácora, sellos, CTPAT). Solo se podrán renombrar sus etiquetas visibles (`labels.ts`) en una fase posterior, si se pide |
| `CheckpointModality`, `CheckpointDirection` | Descriptivos | Se conservan como dato informativo; la **plantilla** aplicada a la caseta sustituye a la modalidad como fuente de verdad |

Otras constantes fijas: 17 puntos de inspección (`INSPECTION_POINT_COUNT`, requisito CTPAT, **protegido**),
`MAX_SEALS`, campos de los formularios de caseta (Zod en `access/schemas.ts`, `vehicles/schemas.ts`, `cargo/schemas.ts`).

---

## 3. Diseño: registro de módulos y acciones

### 3.1 Fuente de verdad en código, reflejo en base de datos

`src/lib/modules/registry.ts` (nuevo) declara la jerarquía con claves inmutables:

```ts
module("pedestrian", { name: "Acceso peatonal", icon: "footprints", order: 10, mandatory: false }, [
  action("pedestrian.entry.employee",   { name: "Entrada empleado",   permission: "access.entry.create" }),
  action("pedestrian.entry.visitor",    { name: "Entrada visitante",  permission: "access.entry.create" }),
  action("pedestrian.entry.contractor", { name: "Entrada contratista",permission: "access.entry.create" }),
  action("pedestrian.entry.supplier",   { name: "Entrada proveedor",  permission: "access.entry.create" }),
  action("pedestrian.exit",             { name: "Salida",             permission: "access.exit.create", closesOpen: true }),
]),
module("cargo", …, [ action("cargo.entry"), action("cargo.exit", { closesOpen: true }), action("cargo.seals"),
  action("cargo.inspection", { permission: "inspection.create" }), action("cargo.yard", { dependsOn: ["cargo.entry"] }) ]),
module("audit", { mandatory: true }, …)   // obligatorio: no aparece interruptor
```

Módulos iniciales: los 11 de la tabla del requerimiento + `utility` separado de `light_vehicle`, `yard`, `offline`
(sin conexión) y los obligatorios `audit`, `security`. Cada acción declara el **permiso** que exige; módulo ≠ permiso:
el permiso dice *quién*, el módulo dice *dónde/cuándo*.

El seed y `db:bootstrap` sincronizan la tabla `modules` (upsert por clave; una clave retirada del código se marca
`retiredAt`, nunca se borra). Una prueba unitaria falla si una Server Action o ruta de caseta no está asociada a una
acción del registro (mismo estilo que `tests/unit/authz-coverage.test.ts`).

### 3.2 Modelo de datos

```mermaid
erDiagram
  modules ||--o{ modules : "padre"
  modules ||--o{ module_settings : "se configura en"
  organizations ||--o{ module_settings : ""
  sites ||--o{ module_settings : ""
  checkpoints ||--o{ module_settings : ""
  roles ||--o{ module_settings : ""
  users ||--o{ module_settings : ""
  config_templates ||--o{ config_template_items : ""
  config_changes }o--|| users : "hecho por"
  config_change_requests }o--|| users : "propone / aprueba"

  modules {
    text key PK "pedestrian.entry.visitor"
    text parent_key FK
    text name
    text description
    text icon
    int  sort_order
    text[] depends_on
    text permission_key
    bool mandatory
    bool default_enabled
    bool closes_open
    timestamptz retired_at
  }
  module_settings {
    text id PK
    text module_key FK
    enum level "PLATFORM|ORGANIZATION|SITE|CHECKPOINT|ROLE|USER"
    text organization_id
    text site_id
    text checkpoint_id
    text role_id
    text user_id
    enum state "ACTIVE|INACTIVE (sin fila = Heredado)"
    timestamptz valid_from
    timestamptz valid_until
    jsonb schedule "dias y franjas, hora del sitio"
    bool allow_close_open
    int  version
  }
  config_templates {
    text id PK
    text name "Caseta peatonal / de carga / mixta"
    text description
  }
  config_template_items {
    text template_id FK
    text module_key FK
    enum state
    jsonb schedule
  }
  config_changes {
    text id PK
    text entity_type "module_setting|catalog_value|custom_field|…"
    text entity_id
    jsonb before
    jsonb after
    text reason "obligatorio"
    text audit_log_id "enlace a la bitácora encadenada"
  }
  config_change_requests {
    text id PK
    jsonb change
    text reason
    enum status "PENDING|APPROVED|REJECTED|APPLIED"
    text requested_by
    text reviewed_by "distinto del solicitante"
  }
```

- `module_settings` tiene índice único por `(module_key, level, objetivo)`; `site_id` queda poblado en los niveles
  sitio/caseta para aplicar la política RLS `site_scope` (las filas de organización/plataforma/rol tienen `site_id` nulo
  y solo las escribe un usuario con todos los sitios).
- `config_changes` es **inmutable** (trigger `sca_immutable_row`, REVOKE de UPDATE/DELETE con `sca_role('app')`, D-055).

### 3.3 Reglas de herencia y resolución

Estados por nivel: **Heredado** (no hay fila), **Activo**, **Inactivo**.

```
efectivo(acción, caseta, rol, usuario, instante t):
  1. Cadena de lugar = [Plataforma, Organización, Sitio, Caseta]; para la acción y cada ancestro (módulo padre):
       - Si algún nivel la tiene INACTIVA            → INACTIVA ("techo": un nivel inferior no la reactiva)
       - Si un nivel la tiene ACTIVA con vigencia u horario y t queda fuera → INACTIVA en t
  2. Encendida = default_enabled  O  algún nivel de la cadena la puso ACTIVA
  3. Nivel Rol:     INACTIVA → apagada para ese rol (solo puede restringir)
  4. Nivel Usuario: INACTIVA → apagada para él; ACTIVA → anula solo una restricción de nivel Rol
                    (excepción puntual), nunca la cadena de lugar ni los permisos
  5. Dependencias: si alguna acción de depends_on está apagada → apagada (motivo "requiere X")
  6. Resultado final = paso 1–5  Y  el usuario tiene el permiso de la acción
```

- Desactivar un **módulo** apaga todas sus acciones (paso 1 recorre ancestros).
- Activar una acción cuyas dependencias están apagadas: la interfaz **advierte** y ofrece activarlas en el mismo
  cambio; el servidor nunca deja una acción encendida con dependencia apagada (paso 5).
- **Vigencia** (`valid_from/valid_until`, UTC) y **horario** (`{dias:[1..7], desde:"06:00", hasta:"22:00"}` en la zona
  del sitio, cruza medianoche si `hasta < desde`) se evalúan en el instante del registro con `src/lib/time.ts`.
- Cada resultado trae su **origen** ("Inactivo por: Sitio Mexicali, 12/12/2026, por seguridad"), para el indicador de
  la matriz y el mensaje 403.
- La función es **pura** (`src/lib/modules/resolve.ts`) y se prueba con tablas de casos (herencia, techo, horario,
  medianoche, vigencia, dependencias, rol/usuario).

**Cierre de registros abiertos:** las acciones con `closes_open` (salidas) siguen permitidas para registros abiertos
antes de la desactivación cuando `allow_close_open` es verdadero (valor por omisión). El administrador ve la advertencia
"Hay 4 personas dentro que ingresaron por este módulo" antes de guardar.

**Plantillas:** se aplican a una caseta (nueva o existente) escribiendo sus `module_settings`; después se ajustan a mano.
**Copiar configuración** de otra caseta o sitio = copiar sus filas (mismo flujo de cambio, con motivo y auditoría).

---

## 4. Efecto en la operación

| Requisito | Cómo |
|---|---|
| Desaparece de pantalla, menú, búsqueda y atajos | `caseta/page.tsx`, `nav.ts`, `scan-bar.tsx` y los formularios reciben el **conjunto de acciones efectivas** de la caseta y **no renderizan** lo apagado (hoy algunos botones solo se deshabilitan) |
| El servidor rechaza (403 claro) | Nuevo `requireCheckpointAction(user, checkpointId, "cargo.entry")` que envuelve `resolveCheckpoint` y es la **única** puerta de las acciones de caseta; rutas no ligadas a caseta usan `requireSiteModule(user, siteId, "analytics")`. Mensaje: "Este módulo está desactivado en Caseta 3 (desde 12/12/2026)" |
| Sincronización sin conexión | `/api/caseta/sync` resuelve la configuración **en el instante `capturedAt`** (historial de `config_changes`), no en el de llegada |
| Tiempo real < 2 s | Ver D-056: evento `config` por el **SSE existente** (`/api/live`, PG `LISTEN/NOTIFY`); la tableta vuelve a pedir su configuración y re-renderiza |
| Uso sin conexión | La tableta guarda su configuración efectiva (con versión) en IndexedDB y oculta lo apagado aunque no tenga red; al reconectar la refresca. El servidor siempre vuelve a validar |
| Monitor y analítica | Las secciones de un módulo inactivo en **todos** los sitios filtrados se ocultan; un interruptor "incluir módulos inactivos" muestra el histórico (los datos nunca se borran) |

---

## 5. Catálogos configurables

### 5.1 Catálogos existentes (tablas tipadas)

Se conservan sus tablas (tienen llaves foráneas, RLS y lógica) y se les agrega lo común:

- `sort_order` (reordenar arrastrando), `scope_level` + `organization_id`/`site_id`/`checkpoint_id` del valor
  (p. ej. "Maniobra ferroviaria" solo en Mexicali).
- **Baja solo lógica:** el motor genérico deja de permitir borrado físico; si el valor tiene referencias, solo se
  desactiva. Los registros históricos siguen mostrando su nombre (se leen por id sin filtrar `active`).
- **Disponibilidad por caseta:** tabla `catalog_restrictions (catalog_key, level, objetivo, allowed_value_ids[])`. Se
  intersecta hacia abajo: si el sitio permite {Carga, Descarga, Vacío} y la caseta 3 permite {Carga, Descarga}, la
  caseta ofrece solo esas dos. Sin restricción = todos los valores activos de su alcance.
- **Excel:** exportar/importar por catálogo con `exceljs` (ya en el proyecto): plantilla descargable, validación fila
  por fila con el mismo Zod del formulario, vista previa de errores y aplicación en una transacción auditada.

Valores con significado en código (`MovementType.LOAD`, etc.) llevan `system_code` inmutable: se pueden **renombrar**,
**reordenar** y **restringir por caseta**, pero no cambiar su clave ni desactivarse globalmente si el código los requiere.
Un valor nuevo en un catálogo con comportamiento (tipos de movimiento) elige **"se comporta como"** uno de los valores de
sistema (p. ej. "Maniobra ferroviaria" → se comporta como `YARD_MOVE`).

### 5.2 Catálogos nuevos (constructor sin código)

```mermaid
erDiagram
  custom_catalogs ||--o{ custom_catalog_fields : "define"
  custom_catalogs ||--o{ custom_catalog_values : "contiene"
  custom_catalog_values ||--o{ custom_catalog_values : "padre / hijo"
  custom_catalogs ||--o{ custom_catalogs : "catálogo padre (jerarquía)"
  custom_catalog_fields }o--o| custom_catalogs : "relación con otro catálogo"

  custom_catalogs {
    text id PK
    text key UK "andenes_cliente (inmutable)"
    text name
    text description
    text icon
    enum scope_level "GLOBAL|ORGANIZATION|SITE|CHECKPOINT"
    text[] managed_by_roles "SUPERADMIN, SECURITY_MANAGER"
    text parent_catalog_id
    int  schema_version
    bool system "true para enums migrados"
  }
  custom_catalog_fields {
    text id PK
    text catalog_id FK
    text key "inmutable una vez usado"
    text label
    enum type "TEXT|NUMBER|DATE|LIST|BOOLEAN|FILE|RELATION"
    bool required
    jsonb default_value
    jsonb validation "min,max,longitud,regex,opciones"
    text relation_catalog_key
    int  sort_order
    bool personal_data
  }
  custom_catalog_values {
    text id PK
    text catalog_id FK
    text parent_value_id
    text code
    text label
    jsonb data "validado contra schema_version"
    text system_code "solo enums migrados"
    bool active
    int  sort_order
    text site_id "RLS cuando el alcance es sitio/caseta"
  }
```

- Las mismas tablas sirven para los **enums de clasificación migrados** (`TrailerType`, `SealType`, `DocumentType`,
  `CompanyType`, `BadgeType`, `ZoneType`) como catálogos `system = true`.
- `managed_by_roles` se combina con permisos: crear catálogos es solo del Superadmin; administrar valores, del rol
  indicado y dentro de sus sitios.
- Un catálogo se **vincula a un formulario** creando un campo personalizado de tipo "lista de catálogo" (§6).

---

## 6. Campos personalizados en registros

### 6.1 Almacenamiento: JSONB con esquema versionado (D-058)

Columna `custom_fields jsonb NOT NULL DEFAULT '{}'` + `custom_fields_version int` en `access_records`,
`vehicle_access`, `utility_trips` y `cargo_access`; índice **GIN `jsonb_path_ops`**.

| Opción | Ventajas | Desventajas | Decisión |
|---|---|---|---|
| Columnas reales por campo (DDL en caliente) | Tipos nativos | La app tendría que tener DDL (prohibido: `sca_app` no tiene DDL, D-S03); migraciones por cliente | ✗ |
| EAV (fila por campo y registro) | Flexible | Millones de filas, consultas con muchos JOIN, analítica lenta | ✗ |
| **JSONB + definición versionada** | Un solo renglón por registro, GIN para `@>`, sin DDL, histórico intacto | Validación en la app | **✓** |

- Definiciones: `custom_field_definitions` (entidad, clave, tipo, validación, `personal_data`, versión) y
  `custom_field_bindings` (nivel organización/sitio/caseta, obligatorio, orden, fase *entrada/salida*). Misma herencia
  que los módulos (techo de inactivo).
- El servidor construye el **esquema Zod** desde la definición vigente (en caché por versión), lo aplica en Server
  Actions **y** en `/api/caseta/sync`, y guarda los valores con su versión. Un registro viejo se muestra con la
  definición de su versión.
- Una clave de campo no cambia de tipo una vez usada (se crea otro campo); desactivarlo no borra datos.
- `personal_data = true` → el valor se cifra por sobre (`field-encryption.ts`), se enmascara en listas, no se ofrece
  para agrupar en analítica y lo limpia la anonimización/ARCO. Los campos de archivo/foto pasan por `storeEvidence()`
  y guardan solo el id de evidencia.
- Registros cerrados: el trigger `access_records_guard` (y equivalentes) tratará `custom_fields` como inmutable salvo
  enmienda aprobada.
- Aparecen en detalle, búsqueda (`custom_fields @> '{"orden_compra":"4500123"}'`), filtros, exportaciones y analítica
  (agrupar por campos tipo lista), siempre pasando por `where()` de `analytics/sql.ts`.

### 6.2 Campos protegidos

Registro de campos fijos por formulario (nombre, tipo de persona, identificación, placas, sellos, inspección, horas,
caseta, oficial…) marcados `protected`: la interfaz no ofrece ocultarlos ni volverlos opcionales y la validación de
claves rechaza colisiones con ellos.

### 6.3 Validación de claves

`^[a-z][a-z0-9_]{1,39}$`, sin colisión con campos del sistema, columnas de la tabla, palabras reservadas de SQL o
JavaScript (`__proto__`, `constructor`, `prototype`) ni otro campo del mismo formulario. Las etiquetas son texto libre
con límite y se escapan al mostrarse (React). Las expresiones regulares de validación se prueban contra ReDoS
(longitud máxima del patrón y del valor, y tiempo límite con `RegExp` de prueba en el guardado).

---

## 7. Interfaz de administración

Nueva sección **Administración → Configuración de módulos** (la actual "Configuración" pasa a llamarse
"Parámetros generales"):

1. **Matriz de módulos**: filas = módulos/acciones (agrupadas, plegables), columnas = casetas de un sitio o sitios de la
   organización; celda con interruptor de tres estados y punto de color del valor efectivo, con su origen al pasar el
   cursor.
2. **Detalle de caseta**: lista de lo que verá el oficial y **vista previa** de la pantalla de caseta (el mismo componente
   de la pantalla, con datos de muestra).
3. **Catálogos**: administrador (valores, orden, alcance, disponibilidad por caseta, Excel) y **constructor**.
4. **Campos personalizados** por formulario.
5. **Plantillas** y **copiar configuración**.
6. **Buscador** "¿qué casetas tienen activo X?".
7. **Historial y reversión** por elemento.
8. **Solicitudes pendientes** (si la doble aprobación está activa).
9. **Reporte "Configuración vigente por sitio y caseta"** en Excel/PDF.

Antes de guardar, el servidor calcula el **impacto** (personas/vehículos/unidades dentro que entraron por ese módulo,
casetas afectadas, formularios que pierden un campo) y lo muestra en el diálogo de confirmación, que exige **motivo**.

---

## 8. Seguridad, auditoría y control de cambios

| Control | Diseño |
|---|---|
| Permisos nuevos | `config.view` (consultar y exportar el reporte; Auditor), `config.manage` (configurar módulos y valores de catálogo **en sus sitios**; Responsable de seguridad), `config.build` (crear catálogos, campos y plantillas; **solo Superadmin**), `config.approve` (aprobar solicitudes). Se regeneran `security/matriz-permisos.json` y `security/docs/generados/PERMISOS.md` (el requerimiento menciona `security/MATRIZ_PERMISOS.md`: en este repositorio la matriz vive en esos dos archivos) |
| Alcance | Niveles Plataforma/Organización/Rol solo para usuarios con todos los sitios; Sitio/Caseta validados con `scopedSiteIds(user)` y RLS. Un Responsable de seguridad nunca activa lo que un nivel superior desactivó (lo impide la resolución) |
| Reautenticación | `requireRecentAuth(user)` en toda acción de configuración (D-S19) |
| Doble aprobación | Parámetro `config.dualApproval` (apagado por omisión). Encendido: desactivar módulos (y opcionalmente todo cambio) crea una solicitud; la aprueba otro usuario con `config.approve`; se audita la solicitud y la aplicación |
| Auditoría | Cada cambio → `writeAudit(action: "CONFIG_CHANGE", before, after, reason)` en la misma transacción (cadena hash) + fila inmutable en `config_changes` con la instantánea para **revertir**. Revertir es un cambio nuevo con motivo, nunca un borrado |
| Validación | Zod estricto en todas las entradas (claves, horarios, fechas, ids), límites de tamaño (`bodyLimitFor`) y cuotas |
| IDOR | Casos nuevos en `tests/security/idor.test.ts`: Responsable de seguridad de otro sitio intentando configurar una caseta ajena → error y BD sin cambios |
| Matriz de cumplimiento | Controles nuevos en `security/MATRICES.xlsx` (vía `scripts/documentos-seguridad.ts`) y en `security/docs/CUESTIONARIO_SIG_CAIQ.md` (gestión de cambios, segregación de funciones) |

---

## 9. Rendimiento

- **Caché por versión (D-059):** un contador global `config_version` (fila en BD + clave en Redis) se incrementa en cada
  cambio. La configuración efectiva *sin evaluar horario* se guarda en Redis con llave
  `cfg:{version}:{checkpointId}:{roleId}:{userId}` y en memoria del proceso; el horario y la vigencia se evalúan al
  momento (función pura, microsegundos), así un cambio de hora no requiere invalidar nada.
- Sin Redis disponible: se resuelve desde BD (consulta única con índices), sin fallar abierto.
- **Medición:** prueba que mide la carga de `/caseta` antes y después (k6 de `tests/carga` + medición en prueba de
  integración); objetivo de resolución < 100 ms (esperado < 5 ms con caché).

---

## 10. Impacto en el código existente

| Área | Cambio |
|---|---|
| `src/lib/modules/` (nuevo) | `registry.ts`, `resolve.ts` (puro), `service.ts` (lectura con caché, escritura auditada), `guards.ts` (`requireCheckpointAction`, `requireSiteModule`), `impact.ts` |
| `src/lib/access/service.ts`, `vehicles/*`, `cargo/*`, `shift/*`, `visits/*` | Las acciones dejan de llamar `resolveCheckpoint` directo y usan el guardia con su clave de acción |
| `src/app/(app)/caseta/**` | Render condicionado por acciones efectivas; desaparecen botones deshabilitados; formularios con campos personalizados (componente genérico) |
| `src/app/api/caseta/sync` | Validación por acción en `capturedAt` + campos personalizados |
| `src/app/api/live` + `src/lib/realtime/bus.ts` | Tipo de evento `config` con alcance sitio/caseta |
| `src/lib/catalogs/*` | Orden, alcance, restricciones, baja lógica forzosa, Excel, catálogos dinámicos |
| `src/components/app/nav.ts` | Filtro por módulos además de permisos |
| `analytics/*`, `monitor/*` | Ocultar secciones de módulos inactivos; agrupar por campos personalizados tipo lista |
| `prisma/schema.prisma` + migraciones | Tablas nuevas, columnas `sort_order`/alcance/`custom_fields`, FKs de enums migrados |
| `prisma/sql/roles.sql` + migraciones | Grants con `sca_role()`, inmutabilidad de `config_changes`, RLS en tablas con `site_id` |
| `.semgrep/sca.yml` | Regla: en `src/app/(app)/caseta/**` no llamar `resolveCheckpoint(` directamente |
| `CLAUDE.md` | Regla nueva: ningún módulo, acción o catálogo nuevo fijo en código |

---

## 11. Plan de migración sin pérdida de datos

Todas las migraciones son **aditivas** (expandir → migrar → contraer), revisadas con `--create-only`.

| Paso | Qué | Riesgo | Reversa |
|---|---|---|---|
| M1 | Tablas `modules`, `module_settings`, `config_*`, `catalog_restrictions`, `custom_*`; RLS e inmutabilidad | Nulo (tablas nuevas vacías) | Eliminar tablas |
| M2 | Sincronizar registro de módulos (seed y bootstrap). **Sin filas de configuración = todo activo como hoy** | Nulo | — |
| M3 | `sort_order` y alcance en catálogos tipados (valor por omisión: global, orden alfabético actual) | Nulo | Ignorar columnas |
| M4 | Catálogos de sistema para `TrailerType`, `SealType`, `DocumentType`, `CompanyType`, `BadgeType`, `ZoneType` con `system_code` = valor del enum; columnas FK nuevas **anulables**; relleno por lotes (`UPDATE … FROM … WHERE system_code = enum::text`) | Bajo; se verifica que **0** filas queden sin FK antes de seguir | Las columnas enum siguen intactas |
| M5 | El código lee/escribe la FK; el enum se deja de escribir y queda anulable (una versión de convivencia) | Medio; cubierto por pruebas de integración y E2E | Volver a leer el enum (sigue lleno) |
| M6 | (Versión posterior, decisión aparte) Eliminar columnas enum ya vacías de uso | — | Respaldo previo |
| M7 | `custom_fields` + `custom_fields_version` + índices GIN (`CREATE INDEX CONCURRENTLY` fuera de transacción en producción) | Bajo | Ignorar columnas |

`access_levels.allowed_zone_types ZoneType[]` se migra a tabla puente `access_level_zone_types` en M4–M5.
Los registros históricos no cambian de significado: los ids y nombres anteriores siguen resolviéndose.

### 11.1 Datos de demostración (seed)

- **Mexicali · Caseta 3 · Carga**: módulo "Acceso peatonal" **Inactivo** (motivo: "Caseta sin acceso peatonal").
- **Tijuana · Caseta 2 · Entrada de carga** : "Transporte de carga" Activo **06:00–22:00**.
- Catálogo personalizado **"Andenes del cliente"** con campos *Cliente* (lista), *Capacidad (t)* (número) y
  *Refrigerado* (sí/no), vinculado al formulario de carga en dos casetas.
- Campo personalizado **"Orden de compra"** (texto, obligatorio, regex) en entradas de **proveedor**, a nivel de la
  organización demo.
- Plantillas "Caseta peatonal", "Caseta de carga" y "Caseta mixta".

---

## 12. Decisiones que se proponen

| # | Decisión |
|---|---|
| D-056 | **Tiempo real por el SSE existente, no WebSocket.** El sistema ya tiene `/api/live` (SSE + `LISTEN/NOTIFY`) autenticado, revalidado cada 30 s y probado detrás de Caddy/ALB; la configuración solo viaja del servidor a la tableta. Un WebSocket agregaría otro canal, otro método HTTP en el borde (SEC-031) y otra superficie. Latencia esperada < 1 s |
| D-057 | Módulos ≠ permisos: el registro de módulos es la fuente de verdad en código; los permisos siguen siendo RBAC. El resultado es la **conjunción** |
| D-058 | Campos personalizados en **JSONB versionado + GIN** (§6.1) |
| D-059 | Caché por **versión global** de configuración; horario y vigencia evaluados al momento |
| D-060 | Enums de **comportamiento** y de **estado** no se vuelven catálogos; los de **clasificación** sí, con `system_code` protegido |
| D-061 | Catálogos existentes conservan su tabla tipada; los nuevos y los enums migrados usan tablas dinámicas |
| D-062 | La sincronización sin conexión valida contra la configuración vigente en `capturedAt` (historial inmutable de cambios) |

---

## 13. Plan de implementación (commits `feat(config):`)

| Etapa | Contenido | Pruebas |
|---|---|---|
| C1 | Registro de módulos, resolución pura, tablas M1–M2, sincronización en seed/bootstrap | Unitarias de herencia, techo, horario, vigencia, dependencias, rol/usuario |
| C2 | Guardias en servidor (acciones de caseta, rutas, sync con `capturedAt`), mensajes 403, Semgrep | Integración y seguridad: rechazo directo por API/acción/sync; IDOR; cobertura de acciones |
| C3 | Pantalla de caseta, menú, búsqueda y atajos según configuración; evento SSE `config`; caché offline | E2E: desactivar peatonal en Caseta 3 → desaparece en < 2 s y la API rechaza |
| C4 | Interfaz: matriz, detalle con vista previa, plantillas, copiar, buscador, impacto, historial/revertir, doble aprobación, reporte | E2E y seguridad (reautenticación, alcance del Responsable de seguridad) |
| C5 | Catálogos: orden, alcance, restricciones por caseta, baja lógica, Excel; M3 | Integración: valor desactivado no se ofrece y el histórico lo muestra |
| C6 | Constructor de catálogos y enums migrados (M4–M5) | Integración: relleno 0 filas sin FK; E2E del constructor |
| C7 | Campos personalizados (M7): formularios, validación servidor y sync, detalle, búsqueda, exportación, analítica | Integración y E2E: "Orden de compra" solo en las casetas vinculadas |
| C8 | Rendimiento (medición antes/después), seed de demostración, `MANUAL_CONFIGURACION.md` con capturas, matrices de seguridad, `CLAUDE.md` | Suite completa (unitarias, integración, seguridad, E2E) |

Es un cambio grande: estimo que cada etapa es un commit (o dos) verificable por separado, y que el sistema queda
funcionando igual que hoy al final de cada una.

---

## 14. Preguntas para confirmar antes de implementar

1. **Tiempo real por SSE** en lugar de WebSocket (D-056): ¿de acuerdo? Cumple el "menos de 2 segundos".
2. **Nivel Usuario**: propongo que una excepción de usuario solo pueda **reactivar algo que su rol tenía restringido**,
   nunca algo apagado en la organización, sitio o caseta. ¿Correcto?
3. **Enums**: propongo **no** volver configurables los tipos de persona y de vehículo (cambian reglas de negocio) sino
   permitir **subtipos** configurables que se comportan como uno de ellos. ¿De acuerdo?
4. **Doble aprobación**: ¿apagada por omisión (activable en Parámetros), aplicada solo a *desactivar módulos*?
5. **Responsable de seguridad**: ¿puede administrar **valores** de catálogos de sus sitios (agregar "Maniobra
   ferroviaria" en Mexicali) o eso también queda solo para el Superadmin?
