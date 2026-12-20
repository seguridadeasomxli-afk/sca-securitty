/**
 * Catálogo de permisos granulares. Es la fuente de verdad: el seed sincroniza la
 * tabla `permissions` con esta lista y la matriz de roles se edita desde la UI.
 */
export const PERMISSIONS = {
  // Operación de caseta
  "access.entry.create": { group: "Caseta", description: "Registrar entradas de personas" },
  "access.exit.create": { group: "Caseta", description: "Registrar salidas de personas" },
  "vehicle.entry.create": { group: "Caseta", description: "Registrar entradas/salidas de vehículos ligeros" },
  "cargo.entry.create": { group: "Caseta", description: "Registrar entradas/salidas de transporte de carga" },
  "inspection.create": { group: "Caseta", description: "Realizar inspección de 17 puntos" },
  "shift.handover": { group: "Caseta", description: "Cierre y entrega de turno" },
  "shift.log": { group: "Caseta", description: "Bitácora de novedades del turno" },
  "inside.view": { group: "Caseta", description: "Consultar “dentro ahora” del sitio" },
  "pension.entry.create": { group: "Caseta", description: "Registrar llegadas y salidas del patio pensión" },
  "dockcall.attend": { group: "Caseta", description: "Atender llamadas a andén en el patio pensión (avisar y dar salida)" },

  // Supervisión
  "records.view": { group: "Supervisión", description: "Consultar registros de acceso" },
  "record.edit.closed": { group: "Supervisión", description: "Enmendar registros cerrados" },
  "exception.authorize": { group: "Supervisión", description: "Autorizar excepciones en caseta" },
  "seal.release": { group: "Supervisión", description: "Liberar salidas bloqueadas por sellos" },
  "monitor.view": { group: "Supervisión", description: "Ver monitor en vivo" },
  "monitor.multisite": { group: "Supervisión", description: "Ver monitor de varios sitios" },
  "alerts.view": { group: "Supervisión", description: "Ver alertas" },
  "alerts.manage": { group: "Supervisión", description: "Atender y resolver alertas" },
  "muster.run": { group: "Supervisión", description: "Generar reporte de evacuación y pase de lista" },

  // Embarques (patio pensión y llamadas a andén, D-064)
  "shipping.view": { group: "Embarques", description: "Ver monitor de embarques (patio pensión, cargas en planta y andenes)" },
  "dockcall.request": { group: "Embarques", description: "Llamar unidades del patio pensión a un andén, cambiar el andén o cancelar" },

  // Anfitriones
  "visit.preregister": { group: "Visitas", description: "Pre-registrar visitas propias" },
  "visit.preregister.any": { group: "Visitas", description: "Pre-registrar visitas a nombre de cualquier anfitrión" },

  // Analítica
  "analytics.view": { group: "Analítica", description: "Ver dashboard de analítica" },
  "reports.export": { group: "Analítica", description: "Exportar a Excel / PDF" },
  "reports.schedule": { group: "Analítica", description: "Programar reportes por correo" },

  // Catálogos
  "catalogs.view": { group: "Catálogos", description: "Consultar catálogos" },
  "catalogs.manage": { group: "Catálogos", description: "Crear y editar catálogos" },
  "employees.import": { group: "Catálogos", description: "Importación masiva de empleados" },
  "blacklist.view": { group: "Catálogos", description: "Consultar lista restringida" },
  "blacklist.manage": { group: "Catálogos", description: "Administrar lista restringida" },
  "badges.manage": { group: "Catálogos", description: "Administrar inventario de gafetes" },

  // Administración
  "devices.manage": { group: "Administración", description: "Registrar y revocar tabletas de caseta" },
  "sites.manage": { group: "Administración", description: "Administrar sitios, zonas, andenes y casetas" },
  "users.manage": { group: "Administración", description: "Administrar usuarios" },
  "roles.manage": { group: "Administración", description: "Administrar roles y permisos" },
  "settings.manage": { group: "Administración", description: "Configuración global (retención, límites)" },
  "audit.view": { group: "Administración", description: "Consultar bitácora de auditoría" },
  "privacy.manage": { group: "Administración", description: "Exportación y anonimización de datos personales (LFPDPPP)" },

  // Configuración de módulos y catálogos (docs/CONFIGURACION_MODULOS.md)
  "config.view": { group: "Configuración", description: "Consultar la configuración de módulos y su historial" },
  "config.manage": { group: "Configuración", description: "Activar o desactivar módulos y valores de catálogo en sus sitios" },
  "config.build": { group: "Configuración", description: "Construir catálogos, campos personalizados y plantillas (superadministrador)" },
  "config.approve": { group: "Configuración", description: "Aprobar cambios de configuración con doble control" },
} as const satisfies Record<string, { group: string; description: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ALL_PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}
