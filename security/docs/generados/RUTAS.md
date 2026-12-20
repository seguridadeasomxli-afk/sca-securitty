<!-- Generado por scripts/documentos-seguridad.ts: no editar a mano. -->

# Rutas, APIs y Server Actions con su guarda (generado desde el código)

Extraído de `src/app`. «Guardas» = funciones que validan sesión del servidor, MFA y permisos;
«Permisos» = permisos citados en el archivo o función. La autorización por sitio y la prueba
dinámica están en `security/EVIDENCIAS/ola4/matriz-autorizacion.md`.

## Páginas (75)

| URL | Archivo | Guardas | Permisos |
|---|---|---|---|
| / | (app)/page.tsx | requirePagePermission | access.entry.create, analytics.view, catalogs.view, inside.view, monitor.view, shipping.view, visit.preregister, visit.preregister.any |
| /admin/auditoria | (app)/admin/auditoria/page.tsx | requirePagePermission | alerts.manage, audit.view |
| /admin/campos-personalizados | (app)/admin/campos-personalizados/page.tsx | requirePagePermission | config.build, config.manage, config.view |
| /admin/catalogos-personalizados | (app)/admin/catalogos-personalizados/page.tsx | requirePagePermission | config.build, config.manage, config.view |
| /admin/configuracion | (app)/admin/configuracion/page.tsx | requirePagePermission | settings.manage |
| /admin/dispositivos | (app)/admin/dispositivos/page.tsx | requirePagePermission | devices.manage |
| /admin/modulos | (app)/admin/modulos/page.tsx | requirePagePermission | config.manage, config.view |
| /admin/modulos/aprobaciones | (app)/admin/modulos/aprobaciones/page.tsx | requirePagePermission | config.approve, config.view |
| /admin/modulos/historial | (app)/admin/modulos/historial/page.tsx | requirePagePermission | config.manage, config.view |
| /admin/modulos/plantillas | (app)/admin/modulos/plantillas/page.tsx | requirePagePermission | config.build, config.view |
| /admin/privacidad | (app)/admin/privacidad/page.tsx | requirePagePermission | privacy.manage |
| /admin/roles | (app)/admin/roles/page.tsx | requirePagePermission | roles.manage |
| /admin/usuarios | (app)/admin/usuarios/page.tsx | requirePagePermission | users.manage |
| /admin/usuarios/[id] | (app)/admin/usuarios/[id]/page.tsx | requirePagePermission | audit.view, users.manage |
| /admin/usuarios/nuevo | (app)/admin/usuarios/nuevo/page.tsx | requirePagePermission | users.manage |
| /alertas | (app)/alertas/page.tsx | requirePagePermission | alerts.view |
| /alertas/[id] | (app)/alertas/[id]/page.tsx | requirePagePermission | alerts.manage, alerts.view, seal.release |
| /analitica | (app)/analitica/page.tsx | requirePagePermission | analytics.view, reports.export, reports.schedule |
| /analitica/detalle | (app)/analitica/detalle/page.tsx | requirePagePermission | analytics.view, reports.export |
| /analitica/reportes | (app)/analitica/reportes/page.tsx | requirePagePermission | reports.schedule |
| /caseta | (app)/caseta/page.tsx | requirePagePermission | access.entry.create, access.exit.create, cargo.entry.create, inside.view, muster.run, pension.entry.create, shift.handover, shift.log, vehicle.entry.create |
| /caseta/carga | (app)/caseta/carga/page.tsx | requirePagePermission | cargo.entry.create |
| /caseta/carga/[id] | (app)/caseta/carga/[id]/page.tsx | requirePagePermission | cargo.entry.create |
| /caseta/carga/[id]/salida | (app)/caseta/carga/[id]/salida/page.tsx | requirePagePermission | cargo.entry.create |
| /caseta/carga/entrada | (app)/caseta/carga/entrada/page.tsx | requirePagePermission | cargo.entry.create |
| /caseta/dentro | (app)/caseta/dentro/page.tsx | requirePagePermission | access.exit.create, inside.view |
| /caseta/entrada | (app)/caseta/entrada/page.tsx | requirePagePermission | access.entry.create |
| /caseta/entrada/empleado | (app)/caseta/entrada/empleado/page.tsx | requirePagePermission | access.entry.create |
| /caseta/entrada/externo | (app)/caseta/entrada/externo/page.tsx | requirePagePermission | access.entry.create |
| /caseta/novedades | (app)/caseta/novedades/page.tsx | requirePagePermission | shift.log |
| /caseta/patio | (app)/caseta/patio/page.tsx | requirePagePermission | cargo.entry.create |
| /caseta/pendientes | (app)/caseta/pendientes/page.tsx | requirePagePermission | access.entry.create |
| /caseta/pension | (app)/caseta/pension/page.tsx | requirePagePermission | dockcall.attend, pension.entry.create |
| /caseta/pension/[id] | (app)/caseta/pension/[id]/page.tsx | requirePagePermission | pension.entry.create |
| /caseta/pension/llegada | (app)/caseta/pension/llegada/page.tsx | requirePagePermission | pension.entry.create |
| /caseta/salida | (app)/caseta/salida/page.tsx | requirePagePermission | access.exit.create, cargo.entry.create, inside.view, vehicle.entry.create |
| /caseta/salida/[id] | (app)/caseta/salida/[id]/page.tsx | requirePagePermission | access.exit.create |
| /caseta/turno | (app)/caseta/turno/page.tsx | requirePagePermission | shift.handover |
| /caseta/turno/[id] | (app)/caseta/turno/[id]/page.tsx | requirePagePermission | shift.handover |
| /caseta/utilitario/regreso/[id] | (app)/caseta/utilitario/regreso/[id]/page.tsx | requirePagePermission | vehicle.entry.create |
| /caseta/utilitario/salida | (app)/caseta/utilitario/salida/page.tsx | requirePagePermission | vehicle.entry.create |
| /caseta/vehiculo | (app)/caseta/vehiculo/page.tsx | requirePagePermission | vehicle.entry.create |
| /caseta/vehiculo/entrada | (app)/caseta/vehiculo/entrada/page.tsx | requirePagePermission | vehicle.entry.create |
| /caseta/vehiculo/salida/[id] | (app)/caseta/vehiculo/salida/[id]/page.tsx | requirePagePermission | vehicle.entry.create |
| /catalogos | (app)/catalogos/page.tsx | requirePagePermission | catalogs.view |
| /catalogos/[catalog] | (app)/catalogos/[catalog]/page.tsx | requirePagePermission | config.view, employees.import |
| /catalogos/[catalog]/[id] | (app)/catalogos/[catalog]/[id]/page.tsx | requirePagePermission | audit.view |
| /catalogos/[catalog]/disponibilidad | (app)/catalogos/[catalog]/disponibilidad/page.tsx | requirePagePermission | config.manage, config.view |
| /catalogos/[catalog]/importar | (app)/catalogos/[catalog]/importar/page.tsx | requirePagePermission |  |
| /catalogos/[catalog]/nuevo | (app)/catalogos/[catalog]/nuevo/page.tsx | requirePagePermission |  |
| /catalogos/empleados/importar | (app)/catalogos/empleados/importar/page.tsx | requirePagePermission | employees.import |
| /divulgacion | divulgacion/page.tsx | (layout / pública) |  |
| /embarques | (app)/embarques/page.tsx | requirePagePermission | dockcall.request, shipping.view |
| /gafetes/[employeeId] | (app)/gafetes/[employeeId]/page.tsx | requirePagePermission, requireRecentAuth | catalogs.manage |
| /login | (auth)/login/page.tsx | getSessionUser |  |
| /monitor | (app)/monitor/page.tsx | requirePagePermission | alerts.manage, monitor.view, muster.run |
| /monitor/evacuacion | (app)/monitor/evacuacion/page.tsx | requirePagePermission | muster.run |
| /monitor/evacuacion/[id] | (app)/monitor/evacuacion/[id]/page.tsx | requirePagePermission | muster.run |
| /notificaciones | (app)/notificaciones/page.tsx | requirePagePermission |  |
| /perfil | (app)/perfil/page.tsx | requirePagePermission | access.entry.create |
| /recuperar | (auth)/recuperar/page.tsx | (layout / pública) |  |
| /recuperar/[token] | (auth)/recuperar/[token]/page.tsx | (layout / pública) |  |
| /registros | (app)/registros/page.tsx | requirePagePermission | records.view |
| /registros/[id] | (app)/registros/[id]/page.tsx | requirePagePermission | record.edit.closed, records.view |
| /registros/carga | (app)/registros/carga/page.tsx | requirePagePermission | records.view |
| /registros/carga/[id] | (app)/registros/carga/[id]/page.tsx | requirePagePermission | records.view |
| /registros/utilitarios | (app)/registros/utilitarios/page.tsx | requirePagePermission | records.view |
| /registros/vehiculos | (app)/registros/vehiculos/page.tsx | requirePagePermission | records.view |
| /registros/vehiculos/[id] | (app)/registros/vehiculos/[id]/page.tsx | requirePagePermission | records.view |
| /seguridad/confirmar | seguridad/confirmar/page.tsx | getSessionUser |  |
| /seguridad/inscripcion | seguridad/inscripcion/page.tsx | getSessionUser |  |
| /sin-acceso | (app)/sin-acceso/page.tsx | (layout / pública) |  |
| /visitas | (app)/visitas/page.tsx | getCurrentUser | visit.preregister, visit.preregister.any |
| /visitas/[id] | (app)/visitas/[id]/page.tsx | getCurrentUser | visit.preregister, visit.preregister.any |
| /visitas/nueva | (app)/visitas/nueva/page.tsx | getCurrentUser | visit.preregister, visit.preregister.any |

## APIs (20)

| URL | Métodos | Guardas | Permisos | Verifica origen |
|---|---|---|---|---|
| /api/analitica/detalle | GET | exportContext |  |  |
| /api/analitica/exportar | GET | exportContext |  |  |
| /api/auditoria/exportar | GET | getCurrentUser, recentAuthRedirect | audit.view |  |
| /api/auth/[...nextauth] |  | (pública) |  |  |
| /api/auth/webauthn/opciones | POST | (pública) |  | sí |
| /api/caseta/dispositivo/reto | POST | (pública) |  | sí |
| /api/caseta/latido | POST | checkSession |  | sí |
| /api/caseta/llave-cola | POST | getCurrentUser |  | sí |
| /api/caseta/sync | POST | getCurrentUser | access.entry.create, access.exit.create | sí |
| /api/catalogos/[catalog]/excel | GET | getCurrentUser, recentAuthRedirect |  |  |
| /api/catalogos/empleados/plantilla | GET | requirePermission | employees.import |  |
| /api/configuracion/reporte | GET | getCurrentUser, recentAuthRedirect | config.view |  |
| /api/evacuacion/[id]/pdf | GET | getCurrentUser | muster.run |  |
| /api/evidencias/[id] | GET | getCurrentUser |  |  |
| /api/health | GET | (pública) |  |  |
| /api/live | GET | getCurrentUser | alerts.view, inside.view, monitor.view, muster.run, shipping.view |  |
| /api/monitor | GET | getCurrentUser | monitor.view |  |
| /api/privacidad/[id] | GET | getCurrentUser, recentAuthRedirect | privacy.manage |  |
| /api/security-txt | GET | (pública) |  |  |
| /api/tareas/[job] | POST | isValidTaskToken |  |  |

## Server Actions (89)

| Archivo | Acción | Guardas | Permisos |
|---|---|---|---|
| (app)/actions.ts | logoutAction | getSessionUser |  |
| (app)/admin/auditoria/actions.ts | acknowledgeSecurityAlertAction | requirePermission | alerts.manage |
| (app)/admin/campos-personalizados/actions.ts | deactivateDefinitionAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/campos-personalizados/actions.ts | saveBindingAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/campos-personalizados/actions.ts | saveDefinitionAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/catalogos-personalizados/actions.ts | deactivateFieldAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/catalogos-personalizados/actions.ts | saveCatalogAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/catalogos-personalizados/actions.ts | saveFieldAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/catalogos-personalizados/actions.ts | saveValueAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/configuracion/actions.ts | saveSettingsAction | requirePermission, requireRecentAuth | settings.manage |
| (app)/admin/modulos/actions.ts | applyTemplateAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/modulos/actions.ts | copyConfigAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/modulos/actions.ts | deactivateTemplateAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/modulos/actions.ts | previewAction | requirePermission | config.view |
| (app)/admin/modulos/actions.ts | revertAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/modulos/actions.ts | reviewAction | requirePermission, requireRecentAuth | config.approve |
| (app)/admin/modulos/actions.ts | saveMatrixAction | requirePermission, requireRecentAuth | config.manage |
| (app)/admin/modulos/actions.ts | saveTemplateAction | requirePermission, requireRecentAuth | config.build |
| (app)/admin/privacidad/actions.ts | anonymizeAction | requirePermission, requireRecentAuth | privacy.manage |
| (app)/admin/privacidad/actions.ts | runRetentionAction | requirePermission, requireRecentAuth | privacy.manage |
| (app)/admin/roles/actions.ts | saveRoleMatrixAction | requirePermission, requireRecentAuth | roles.manage |
| (app)/admin/usuarios/actions.ts | saveUserAction | requirePermission, requireRecentAuth | users.manage |
| (app)/admin/usuarios/actions.ts | userOpAction | requirePermission, requireRecentAuth | users.manage |
| (app)/alertas/actions.ts | acknowledgeAlertAction | requirePermission | alerts.manage |
| (app)/alertas/actions.ts | releaseCargoAction | requirePermission, requireRecentAuth | seal.release |
| (app)/alertas/actions.ts | resolveAlertAction | requirePermission | alerts.manage |
| (app)/analitica/reportes/actions.ts | deleteReportAction | requirePermission | reports.schedule |
| (app)/analitica/reportes/actions.ts | saveReportAction | requirePermission | reports.schedule |
| (app)/analitica/reportes/actions.ts | sendNowAction | requirePermission | reports.schedule |
| (app)/analitica/reportes/actions.ts | toggleReportAction | requirePermission | reports.schedule |
| (app)/caseta/actions.ts | employeeEntryAction | requireWithQuota | access.entry.create |
| (app)/caseta/actions.ts | employeeExitAction | requireWithQuota | access.exit.create |
| (app)/caseta/actions.ts | exitAction | requireWithQuota | access.exit.create |
| (app)/caseta/actions.ts | externalEntryAction | requireWithQuota | access.entry.create |
| (app)/caseta/actions.ts | lookupPersonAction | requireWithQuota | access.entry.create |
| (app)/caseta/actions.ts | resolveScanAction | requireWithQuota | inside.view |
| (app)/caseta/actions.ts | selectCheckpointAction | requirePermission |  |
| (app)/caseta/carga/actions.ts | cargoEntryAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | cargoExitAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | cargoPrecheckAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | dockActionAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | driverLookupAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | pensionCallLookupAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | shipmentLookupAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | tractorLookupAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | trailerLookupAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/carga/actions.ts | yardLocationAction | requireWithQuota | cargo.entry.create |
| (app)/caseta/pension/actions.ts | departPensionAction | requireWithQuota | dockcall.attend |
| (app)/caseta/pension/actions.ts | notifyDockCallAction | requireWithQuota | dockcall.attend |
| (app)/caseta/pension/actions.ts | pensionArrivalAction | requireWithQuota | pension.entry.create |
| (app)/caseta/pension/actions.ts | pensionDriverLookupAction | requireWithQuota | pension.entry.create |
| (app)/caseta/pension/actions.ts | pensionLeaveAction | requireWithQuota | pension.entry.create |
| (app)/caseta/pension/actions.ts | pensionPrecheckAction | requireWithQuota | pension.entry.create |
| (app)/caseta/pension/actions.ts | pensionTractorLookupAction | requireWithQuota | pension.entry.create |
| (app)/caseta/pension/actions.ts | pensionTrailerLookupAction | requireWithQuota | pension.entry.create |
| (app)/caseta/turno/actions.ts | handoverAction | requirePermission | shift.handover |
| (app)/caseta/turno/actions.ts | shiftLogAction | requirePermission | shift.log |
| (app)/caseta/vehiculo/actions.ts | plateCheckAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | resolveEmployeeAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | searchInsideAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | utilityDepartureAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | utilityReturnAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | vehicleEntryAction | requireWithQuota | vehicle.entry.create |
| (app)/caseta/vehiculo/actions.ts | vehicleExitAction | requireWithQuota | vehicle.entry.create |
| (app)/catalogos/actions.ts | deleteCatalogAction | requirePermission, requireRecentAuth |  |
| (app)/catalogos/actions.ts | importCatalogAction | requirePermission, requireRecentAuth |  |
| (app)/catalogos/actions.ts | saveCatalogAction | requirePermission, requireRecentAuth |  |
| (app)/catalogos/actions.ts | saveRestrictionAction | requirePermission, requireRecentAuth | config.manage |
| (app)/catalogos/empleados/importar/actions.ts | importEmployeesAction | requirePermission | employees.import |
| (app)/embarques/actions.ts | cancelDockCallAction | requireWithQuota | dockcall.request |
| (app)/embarques/actions.ts | changeDockCallAction | requireWithQuota | dockcall.request |
| (app)/embarques/actions.ts | requestDockCallAction | requireWithQuota | dockcall.request |
| (app)/gafetes/actions.ts | reissueBadgeAction | requirePermission, requireRecentAuth | catalogs.manage |
| (app)/monitor/evacuacion/actions.ts | addLateEntriesAction | requirePermission | muster.run |
| (app)/monitor/evacuacion/actions.ts | checkMusterAction | requirePermission | muster.run |
| (app)/monitor/evacuacion/actions.ts | closeMusterAction | requirePermission | muster.run |
| (app)/monitor/evacuacion/actions.ts | startMusterAction | requirePermission | muster.run |
| (app)/notificaciones/actions.ts | confirmArrivalAction | requirePermission |  |
| (app)/notificaciones/actions.ts | markAllReadAction | requirePermission |  |
| (app)/perfil/actions.ts | changePasswordAction | requirePermission |  |
| (app)/perfil/actions.ts | setPinAction | requirePermission | access.entry.create |
| (app)/registros/[id]/actions.ts | requestAmendmentAction | requirePermission | record.edit.closed |
| (app)/registros/[id]/actions.ts | reviewAmendmentAction | requirePermission, requireRecentAuth | record.edit.closed |
| (app)/visitas/actions.ts | cancelVisitAction | (ver ayudante del archivo / pública) |  |
| (app)/visitas/actions.ts | createVisitAction | (ver ayudante del archivo / pública) |  |
| (auth)/login/actions.ts | loginAction | (ver ayudante del archivo / pública) |  |
| (auth)/recuperar/actions.ts | requestResetAction | (ver ayudante del archivo / pública) |  |
| (auth)/recuperar/actions.ts | resetPasswordAction | (ver ayudante del archivo / pública) |  |
| seguridad/inscripcion/page.tsx | dynamic | getSessionUser |  |
