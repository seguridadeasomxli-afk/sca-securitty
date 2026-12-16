# Matriz dinámica de autorización (rol × ruta × sitio)

Generada por `tests/e2e/matriz-autorizacion.spec.ts` contra la app en ejecución. Casos: 810; fallas: 0.
Leyenda: ✅ acceso · ✅🔐 acceso tras reautenticación · ➡️caseta pide elegir caseta (sin datos) · ⛔ sin permiso (/sin-acceso o 403) · 🚫404 recurso de otro sitio negado · 🔑 exige sesión.
Sitio propio de los roles limitados: MXL; recurso ajeno: TIJ.

| Ruta | Sitio del recurso | (sin sesión) | superadmin | auditor | seguridad | supervisor.mxl | anfitrion.mxl | guardia.mxl1 |
|---|---|---|---|---|---|---|---|---|
| `/admin/auditoria` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/admin/configuracion` | - | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/admin/dispositivos` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ⛔ |
| `/admin/privacidad` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/admin/roles` | - | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/admin/usuarios/[id]` | MXL | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/admin/usuarios/nuevo` | - | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/admin/usuarios` | - | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/alertas/[id]` | MXL | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/alertas` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/analitica/detalle` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/analitica` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/analitica/reportes` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/caseta/carga/[id]` | MXL | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/carga/[id]/salida` | MXL | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/carga/entrada` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/carga` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/dentro` | - | 🔑 | ➡️caseta | ➡️caseta | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/entrada/empleado` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/entrada/externo` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/entrada` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/caseta/novedades` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ✅ |
| `/caseta/patio` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/pendientes` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/caseta/salida/[id]` | MXL | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/salida` | - | 🔑 | ➡️caseta | ➡️caseta | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/turno/[id]` | MXL | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/caseta/turno` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/utilitario/regreso/[id]` | MXL | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/utilitario/salida` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/vehiculo/entrada` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/vehiculo` | - | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/caseta/vehiculo/salida/[id]` | MXL | 🔑 | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | ✅ |
| `/catalogos/empleados/importar` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/gafetes/[employeeId]` | MXL | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/monitor/evacuacion/[id]` | MXL | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/monitor/evacuacion` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/monitor` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/notificaciones` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `/` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ✅ | ➡️caseta |
| `/perfil` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `/registros/[id]` | MXL | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros/carga/[id]` | MXL | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros/carga` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros/utilitarios` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros/vehiculos/[id]` | MXL | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/registros/vehiculos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/visitas/[id]` | MXL | 🔑 | ✅ | ⛔ | ✅ | ✅ | ✅ | ⛔ |
| `/visitas/nueva` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ✅ | ⛔ |
| `/visitas` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ✅ | ⛔ |
| `/catalogos/sitios` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/sitios/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/zonas` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/zonas/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/andenes` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/andenes/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/casetas` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/casetas/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/dispositivos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/dispositivos/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/turnos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/turnos/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/empresas` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/empresas/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/documentos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/documentos/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/empleados` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/empleados/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/personas` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/personas/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/choferes` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/choferes/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/vehiculos` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/vehiculos/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/remolques` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/remolques/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/niveles-acceso` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/niveles-acceso/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/gafetes` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/gafetes/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/lista-restringida` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/lista-restringida/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/tipos-identificacion` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/tipos-identificacion/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/motivos-visita` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/motivos-visita/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/tipos-movimiento` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/tipos-movimiento/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/tipos-operacion` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/tipos-operacion/nuevo` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/catalogos/sobreestancia` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/catalogos/sobreestancia/nuevo` | - | 🔑 | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/catalogos/[catalog]/[id]` | MXL | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/api/monitor` | - | 🔑 | ✅ | ✅ | ✅ | ✅ | ⛔ | ⛔ |
| `/api/analitica/exportar?formato=xlsx` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/api/analitica/detalle?vista=personas&formato=xlsx` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/api/auditoria/exportar?desde=2026-12-15&hasta=2026-12-15` | - | 🔑 | ✅ | ✅ | ✅ | ⛔ | ⛔ | ⛔ |
| `/api/catalogos/empleados/plantilla` | - | 🔑 | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/api/evacuacion/[id]/pdf` | MXL | 🔑 | ✅ | ⛔ | ✅ | ✅ | ⛔ | ✅ |
| `/admin/usuarios/[id]` | TIJ |  | ✅ | ⛔ | ⛔ | ⛔ | ⛔ | ⛔ |
| `/alertas/[id]` | TIJ |  | ✅ | ✅ | ✅ | 🚫404 | ⛔ | ⛔ |
| `/caseta/carga/[id]` | TIJ |  | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | 🚫404 |
| `/caseta/carga/[id]/salida` | TIJ |  | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | 🚫404 |
| `/caseta/salida/[id]` | TIJ |  | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | 🚫404 |
| `/caseta/turno/[id]` | TIJ |  | ✅ | ⛔ | ✅ | 🚫404 | ⛔ | 🚫404 |
| `/caseta/utilitario/regreso/[id]` | TIJ |  | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | 🚫404 |
| `/caseta/vehiculo/salida/[id]` | TIJ |  | ➡️caseta | ⛔ | ➡️caseta | ➡️caseta | ⛔ | 🚫404 |
| `/gafetes/[employeeId]` | TIJ |  | ✅ | ⛔ | ✅ | ⛔ | ⛔ | ⛔ |
| `/monitor/evacuacion/[id]` | TIJ |  | ✅ | ⛔ | ✅ | 🚫404 | ⛔ | 🚫404 |
| `/registros/[id]` | TIJ |  | ✅ | ✅ | ✅ | 🚫404 | ⛔ | ⛔ |
| `/registros/carga/[id]` | TIJ |  | ✅ | ✅ | ✅ | 🚫404 | ⛔ | ⛔ |
| `/registros/vehiculos/[id]` | TIJ |  | ✅ | ✅ | ✅ | 🚫404 | ⛔ | ⛔ |
| `/visitas/[id]` | TIJ |  | ✅ | ⛔ | ✅ | 🚫404 | 🚫404 | ⛔ |
| `/catalogos/[catalog]/[id]` | TIJ |  | ✅ | ✅ | ✅ | 🚫404 | ⛔ | ⛔ |
| `/api/evacuacion/[id]/pdf` | TIJ |  | ✅ | ⛔ | ✅ | 🚫404 | ⛔ | 🚫404 |
