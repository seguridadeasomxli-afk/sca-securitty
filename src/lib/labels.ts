/** Etiquetas en español (México) para los enums del modelo. */

export type LabelMap = Record<string, string>;

export const ZONE_TYPE: LabelMap = {
  PATIO: "Patio",
  DOCKS: "Andenes",
  OFFICES: "Oficinas",
  WAREHOUSE: "Almacén",
  WORKSHOP: "Taller",
  RESTRICTED: "Área restringida",
  OTHER: "Otra",
};

export const CHECKPOINT_DIRECTION: LabelMap = { ENTRY: "Entrada", EXIT: "Salida", MIXED: "Mixta" };

export const CHECKPOINT_MODALITY: LabelMap = {
  PEDESTRIAN: "Peatonal",
  LIGHT_VEHICLE: "Vehicular ligero",
  HEAVY_CARGO: "Carga pesada",
  MIXED: "Mixta",
};

export const DEVICE_TYPE: LabelMap = { TABLET: "Tablet", CAMERA: "Cámara", QR_READER: "Lector QR", OTHER: "Otro" };

export const COMPANY_TYPE: LabelMap = {
  CLIENT: "Cliente",
  SUPPLIER: "Proveedor",
  CONTRACTOR: "Contratista",
  CARRIER: "Transportista",
  CORPORATE_VISITOR: "Visitante corporativo",
};

export const COMPANY_STATUS: LabelMap = { ACTIVE: "Activa", SUSPENDED: "Suspendida", INACTIVE: "Inactiva" };

export const DOCUMENT_TYPE: LabelMap = {
  CONTRACT: "Contrato",
  INSURANCE_POLICY: "Póliza de seguro",
  REPSE: "REPSE",
  IMSS: "Opinión IMSS",
  SUA: "SUA",
  DC3: "DC-3",
  IMSS_REGISTRATION: "Alta IMSS",
  FEDERAL_LICENSE: "Licencia federal",
  OTHER: "Otro",
};

export const EMPLOYEE_STATUS: LabelMap = { ACTIVE: "Activo", TERMINATED: "Baja" };

export const PERSON_TYPE: LabelMap = {
  EMPLOYEE: "Empleado",
  VISITOR: "Visitante",
  CONTRACTOR: "Contratista",
  SUPPLIER: "Proveedor",
  DRIVER: "Chofer",
};

export const VEHICLE_CATEGORY: LabelMap = {
  EMPLOYEE: "Empleado",
  VISITOR: "Visitante",
  SUPPLIER: "Proveedor",
  CONTRACTOR: "Contratista",
  COMPANY_UTILITY: "Utilitario empresa",
  COMPANY_PICKUP: "Camioneta utilitaria",
  TRACTOR: "Tracto",
};

export const TRAILER_TYPE: LabelMap = {
  DRY_VAN: "Caja seca",
  REEFER: "Refrigerada",
  FLATBED: "Plataforma",
  CONTAINER_20: "Contenedor 20'",
  CONTAINER_40: "Contenedor 40'",
  CONTAINER_53: "Contenedor 53'",
};

export const BADGE_TYPE: LabelMap = {
  VISITOR: "Visitante",
  CONTRACTOR: "Contratista",
  SUPPLIER: "Proveedor",
  TEMPORARY: "Temporal",
};

export const BADGE_STATUS: LabelMap = {
  AVAILABLE: "Disponible",
  ASSIGNED: "Asignado",
  LOST: "Extraviado",
  DAMAGED: "Dañado",
};

export const RESTRICTED_TARGET: LabelMap = { PERSON: "Persona", VEHICLE: "Vehículo", COMPANY: "Empresa" };

export const RESTRICTION_LEVEL: LabelMap = {
  BLOCK: "Bloqueo total",
  REQUIRES_SUPERVISOR: "Requiere autorización de supervisor",
};

export const ACCESS_STATUS: LabelMap = {
  OPEN: "Dentro",
  CLOSED: "Cerrado",
  DENIED: "Rechazado",
  EXIT_BLOCKED: "Salida bloqueada",
};

export const VISIT_STATUS: LabelMap = {
  SCHEDULED: "Programada",
  ARRIVED: "En sitio",
  COMPLETED: "Concluida",
  CANCELLED: "Cancelada",
  EXPIRED: "Vencida",
};

export const ALERT_SEVERITY: LabelMap = { CRITICAL: "Crítica", HIGH: "Alta", MEDIUM: "Media", LOW: "Baja" };

export const ALERT_TYPE: LabelMap = {
  RESTRICTED_MATCH: "Coincidencia con lista restringida",
  SEAL_MISMATCH: "Sello no coincide",
  EXIT_WITHOUT_ENTRY: "Salida sin entrada",
  DUPLICATE_ENTRY: "Entrada duplicada",
  OVERSTAY: "Sobreestancia",
  BADGE_NOT_RETURNED: "Gafete no devuelto",
  EXPIRED_DOCUMENT: "Documento vencido",
  INSPECTION_REJECTED: "Inspección rechazada",
  VISITOR_NO_HOST: "Visitante sin anfitrión confirmado",
  UTILITY_OVERDUE: "Utilitario sin regreso",
  OFF_HOURS_ENTRY: "Ingreso fuera de horario",
};

export const ALERT_STATUS: LabelMap = { OPEN: "Abierta", ACKNOWLEDGED: "En atención", RESOLVED: "Resuelta" };

export const AUDIT_ACTION: LabelMap = {
  CREATE: "Creación",
  UPDATE: "Edición",
  DELETE: "Baja lógica",
  RESTORE: "Reactivación",
  LOGIN: "Inicio de sesión",
  LOGIN_FAILED: "Intento fallido",
  LOGOUT: "Cierre de sesión",
  EXPORT: "Exportación",
  IMPORT: "Importación",
  AUTHORIZE: "Autorización",
  PASSWORD_CHANGE: "Cambio de contraseña",
  TOTP_ENABLE: "Activación 2FA",
  TOTP_DISABLE: "Desactivación 2FA",
  PERMISSIONS_UPDATE: "Cambio de permisos",
  ACCESS_ENTRY: "Entrada registrada",
  ACCESS_EXIT: "Salida registrada",
  ACCESS_DENIED: "Acceso negado",
  ALERT_CREATED: "Alerta generada",
  EXCEPTION_AUTHORIZED: "Excepción autorizada",
  SUPERVISOR_AUTH_FAILED: "Autorización de supervisor fallida",
  HOST_CONFIRMED: "Anfitrión confirmó visita",
  VISIT_CREATE: "Cita pre-registrada",
  VISIT_CANCEL: "Cita cancelada",
  EVIDENCE_VIEW: "Consulta de evidencia",
};

export function label(map: LabelMap, value: string | null | undefined): string {
  if (!value) return "—";
  return map[value] ?? value;
}

export function options(map: LabelMap): { value: string; label: string }[] {
  return Object.entries(map).map(([value, l]) => ({ value, label: l }));
}
