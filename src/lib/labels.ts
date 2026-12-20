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
  DOCK_CALL_OVERDUE: "Llamada a andén sin atender",
};

export const ALERT_STATUS: LabelMap = { OPEN: "Abierta", ACKNOWLEDGED: "En atención", RESOLVED: "Resuelta" };

export const AUDIT_ACTION: LabelMap = {
  CONFIG_CHANGE: "Cambio de configuración",
  CREATE: "Creación",
  UPDATE: "Edición",
  DELETE: "Baja lógica",
  RESTORE: "Reactivación",
  LOGIN: "Inicio de sesión",
  LOGIN_FAILED: "Intento fallido",
  LOGOUT: "Cierre de sesión",
  EXPORT: "Exportación",
  IMPORT: "Importación",
  AMEND_REQUEST: "Enmienda solicitada",
  AMEND: "Enmienda autorizada",
  AMEND_REJECT: "Enmienda rechazada",
  ANONYMIZE: "Anonimización (ARCO)",
  PURGE: "Purga por retención",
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
  SECURITY_ALERT: "Alerta de seguridad",
  ACKNOWLEDGE: "Alerta atendida",
  MFA_RECOVERY_USED: "Código de recuperación usado",
  WEBAUTHN_ADD: "Passkey registrada",
  WEBAUTHN_REMOVE: "Passkey eliminada",
  RECOVERY_CODES_REGENERATE: "Códigos de recuperación generados",
  SESSIONS_REVOKE: "Sesiones cerradas",
  DEVICE_ENROLL: "Tableta registrada",
  DEVICE_REVOKE: "Tableta revocada",
  PIN_SET: "PIN de caseta definido",
  PIN_RESET: "PIN de caseta restablecido",
  OFFLINE_SYNC: "Registro sin conexión sincronizado",
  EXIT_BLOCKED: "Salida bloqueada",
  EXIT_RELEASED: "Salida liberada por supervisor",
  DOCK_UPDATE: "Movimiento de andén",
  YARD_UPDATE: "Movimiento en patio",
  UTILITY_DEPARTURE: "Salida de utilitario",
  UTILITY_RETURN: "Regreso de utilitario",
  ALERT_ACK: "Alerta en atención",
  ALERT_RESOLVED: "Alerta resuelta",
  EXIT_RELEASE_REMOTE: "Liberación remota de salida",
  MUSTER_START: "Evacuación iniciada",
  MUSTER_CHECK: "Pase de lista",
  MUSTER_CLOSE: "Evacuación cerrada",
  SHIFT_LOG: "Novedad de turno",
  SHIFT_HANDOVER: "Entrega de turno",
  PENSION_ARRIVAL: "Llegada a patio pensión",
  PENSION_LEAVE: "Salida de patio pensión sin llamada",
  PENSION_DEPART: "Salida de patio pensión a planta",
  DOCK_CALL_REQUEST: "Llamada a andén",
  DOCK_CALL_CHANGE: "Cambio de andén en llamada",
  DOCK_CALL_CANCELLED: "Llamada a andén cancelada",
  DOCK_CALL_NOTIFIED: "Operador avisado de llamada",
  DOCK_CALL_ATTENDED: "Llamada a andén atendida",
};

export const PENSION_KIND: LabelMap = { UNIT_WITH_DRIVER: "Unidad con operador", TRAILER_ONLY: "Remolque solo" };
export const PENSION_STATUS: LabelMap = { IN_PENSION: "En espera", CALLED: "Llamada a andén", DEPARTED_TO_PLANT: "Salió a planta", LEFT: "Se retiró" };
export const DOCK_CALL_STATUS: LabelMap = { PENDING: "Pendiente de aviso", NOTIFIED: "Operador avisado", EN_ROUTE: "En camino a planta", ATTENDED: "Atendida", CANCELLED: "Cancelada" };
export const DOCK_CALL_PRIORITY: LabelMap = { NORMAL: "Normal", URGENT: "Urgente" };

export const SEAL_TYPE: LabelMap = {
  BOLT: "Botella (bolt)",
  CABLE: "Cable",
  PLASTIC: "Plástico",
  ELECTRONIC: "Electrónico",
  OTHER: "Otro",
};

export const SEAL_PHASE: LabelMap = { ENTRY: "Entrada", LOADING: "Carga (andén)", EXIT: "Salida" };

export const INSPECTION_RESULT: LabelMap = { APPROVED: "Aprobada", REJECTED: "Rechazada" };

export const INSPECTION_PHASE: LabelMap = { ENTRY: "Entrada", EXIT: "Salida" };

/** Revisión visual de vehículo ligero o utilitario (checklist simple). */
export const VEHICLE_CHECK: LabelMap = {
  body: "Carrocería sin daños nuevos",
  lights: "Luces funcionando",
  tires: "Llantas en buen estado",
  glass: "Cristales sin daños",
  cargo: "Cajuela / caja revisada",
};

/** Nivel de combustible en cuartos de tanque (se guarda como %). */
export const FUEL_LEVELS: { value: number; label: string }[] = [
  { value: 0, label: "Reserva" },
  { value: 25, label: "1/4" },
  { value: 50, label: "1/2" },
  { value: 75, label: "3/4" },
  { value: 100, label: "Lleno" },
];

export function fuelLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return FUEL_LEVELS.find((f) => f.value === value)?.label ?? `${value}%`;
}

export function label(map: LabelMap, value: string | null | undefined): string {
  if (!value) return "—";
  return map[value] ?? value;
}

export function options(map: LabelMap): { value: string; label: string }[] {
  return Object.entries(map).map(([value, l]) => ({ value, label: l }));
}

/** Comportamiento de un tipo de movimiento en la caseta (C5: "se comporta como"). */
export const MOVEMENT_BEHAVIOR: Record<string, string> = {
  LOAD: "Carga",
  UNLOAD: "Descarga",
  EMPTY: "Vacío",
  TRAILER_SWAP: "Cambio de remolque",
  YARD_MOVE: "Maniobra en patio",
};
