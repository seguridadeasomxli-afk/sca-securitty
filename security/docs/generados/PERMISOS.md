<!-- Generado por scripts/documentos-seguridad.ts: no editar a mano. -->

# Permisos por rol (generado desde el código)

Fuente: `src/lib/rbac/permissions.ts` y `src/lib/rbac/roles.ts`. La compuerta de CI
`tests/unit/authz-coverage.test.ts` compara esta matriz con `security/matriz-permisos.json`.

## Roles

| Rol | Nombre | Alcance | Permisos |
|---|---|---|---|
| SUPERADMIN | Superadministrador | Organización | 43 |
| SECURITY_MANAGER | Responsable de Seguridad | Sitios asignados | 39 |
| SHIFT_SUPERVISOR | Supervisor de turno | Sitios asignados | 25 |
| GUARD | Oficial de caseta | Sitios asignados | 11 |
| HOST | Anfitrión | Sitios asignados | 1 |
| AUDITOR | Auditor | Organización | 12 |
| SHIPPING | Embarques | Sitios asignados | 2 |

## Matriz rol × permiso

| Permiso | Grupo | Descripción | SUPERADMIN | SECURITY_MANAGER | SHIFT_SUPERVISOR | GUARD | HOST | AUDITOR | SHIPPING |
|---|---|---|---|---|---|---|---|---|---|
| access.entry.create | Caseta | Registrar entradas de personas | ✔ | ✔ | ✔ | ✔ |  |  |  |
| access.exit.create | Caseta | Registrar salidas de personas | ✔ | ✔ | ✔ | ✔ |  |  |  |
| vehicle.entry.create | Caseta | Registrar entradas/salidas de vehículos ligeros | ✔ | ✔ | ✔ | ✔ |  |  |  |
| cargo.entry.create | Caseta | Registrar entradas/salidas de transporte de carga | ✔ | ✔ | ✔ | ✔ |  |  |  |
| inspection.create | Caseta | Realizar inspección de 17 puntos | ✔ | ✔ | ✔ | ✔ |  |  |  |
| shift.handover | Caseta | Cierre y entrega de turno | ✔ | ✔ | ✔ | ✔ |  |  |  |
| shift.log | Caseta | Bitácora de novedades del turno | ✔ | ✔ | ✔ | ✔ |  |  |  |
| inside.view | Caseta | Consultar “dentro ahora” del sitio | ✔ | ✔ | ✔ | ✔ |  | ✔ |  |
| pension.entry.create | Caseta | Registrar llegadas y salidas del patio pensión | ✔ | ✔ | ✔ | ✔ |  |  |  |
| dockcall.attend | Caseta | Atender llamadas a andén en el patio pensión (avisar y dar salida) | ✔ | ✔ | ✔ | ✔ |  |  |  |
| records.view | Supervisión | Consultar registros de acceso | ✔ | ✔ | ✔ |  |  | ✔ |  |
| record.edit.closed | Supervisión | Enmendar registros cerrados | ✔ | ✔ | ✔ |  |  |  |  |
| exception.authorize | Supervisión | Autorizar excepciones en caseta | ✔ | ✔ | ✔ |  |  |  |  |
| seal.release | Supervisión | Liberar salidas bloqueadas por sellos | ✔ | ✔ | ✔ |  |  |  |  |
| monitor.view | Supervisión | Ver monitor en vivo | ✔ | ✔ | ✔ |  |  | ✔ |  |
| monitor.multisite | Supervisión | Ver monitor de varios sitios | ✔ | ✔ |  |  |  | ✔ |  |
| alerts.view | Supervisión | Ver alertas | ✔ | ✔ | ✔ |  |  | ✔ |  |
| alerts.manage | Supervisión | Atender y resolver alertas | ✔ | ✔ | ✔ |  |  |  |  |
| muster.run | Supervisión | Generar reporte de evacuación y pase de lista | ✔ | ✔ | ✔ | ✔ |  |  |  |
| shipping.view | Embarques | Ver monitor de embarques (patio pensión, cargas en planta y andenes) | ✔ | ✔ | ✔ |  |  | ✔ | ✔ |
| dockcall.request | Embarques | Llamar unidades del patio pensión a un andén, cambiar el andén o cancelar | ✔ | ✔ |  |  |  |  | ✔ |
| visit.preregister | Visitas | Pre-registrar visitas propias | ✔ | ✔ |  |  | ✔ |  |  |
| visit.preregister.any | Visitas | Pre-registrar visitas a nombre de cualquier anfitrión | ✔ | ✔ | ✔ |  |  |  |  |
| analytics.view | Analítica | Ver dashboard de analítica | ✔ | ✔ |  |  |  | ✔ |  |
| reports.export | Analítica | Exportar a Excel / PDF | ✔ | ✔ | ✔ |  |  | ✔ |  |
| reports.schedule | Analítica | Programar reportes por correo | ✔ | ✔ |  |  |  |  |  |
| catalogs.view | Catálogos | Consultar catálogos | ✔ | ✔ | ✔ |  |  | ✔ |  |
| catalogs.manage | Catálogos | Crear y editar catálogos | ✔ | ✔ |  |  |  |  |  |
| employees.import | Catálogos | Importación masiva de empleados | ✔ | ✔ |  |  |  |  |  |
| blacklist.view | Catálogos | Consultar lista restringida | ✔ | ✔ | ✔ |  |  | ✔ |  |
| blacklist.manage | Catálogos | Administrar lista restringida | ✔ | ✔ |  |  |  |  |  |
| badges.manage | Catálogos | Administrar inventario de gafetes | ✔ | ✔ | ✔ |  |  |  |  |
| devices.manage | Administración | Registrar y revocar tabletas de caseta | ✔ | ✔ | ✔ |  |  |  |  |
| sites.manage | Administración | Administrar sitios, zonas, andenes y casetas | ✔ | ✔ |  |  |  |  |  |
| users.manage | Administración | Administrar usuarios | ✔ |  |  |  |  |  |  |
| roles.manage | Administración | Administrar roles y permisos | ✔ |  |  |  |  |  |  |
| settings.manage | Administración | Configuración global (retención, límites) | ✔ |  |  |  |  |  |  |
| audit.view | Administración | Consultar bitácora de auditoría | ✔ | ✔ |  |  |  | ✔ |  |
| privacy.manage | Administración | Exportación y anonimización de datos personales (LFPDPPP) | ✔ | ✔ |  |  |  |  |  |
| config.view | Configuración | Consultar la configuración de módulos y su historial | ✔ | ✔ |  |  |  | ✔ |  |
| config.manage | Configuración | Activar o desactivar módulos y valores de catálogo en sus sitios | ✔ | ✔ |  |  |  |  |  |
| config.build | Configuración | Construir catálogos, campos personalizados y plantillas (superadministrador) | ✔ |  |  |  |  |  |  |
| config.approve | Configuración | Aprobar cambios de configuración con doble control | ✔ | ✔ |  |  |  |  |  |
