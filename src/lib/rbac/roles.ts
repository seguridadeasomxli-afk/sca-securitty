import { ALL_PERMISSION_KEYS, type PermissionKey } from "./permissions";

export const ROLE_KEYS = [
  "SUPERADMIN",
  "SECURITY_MANAGER",
  "SHIFT_SUPERVISOR",
  "GUARD",
  "HOST",
  "AUDITOR",
  "SHIPPING",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Roles cuyo alcance es toda la organización (no dependen de UserSite). */
export const ORG_WIDE_ROLES: ReadonlySet<string> = new Set<RoleKey>(["SUPERADMIN", "AUDITOR"]);

const readOnly = ALL_PERMISSION_KEYS.filter(
  (k) => k.endsWith(".view") || k === "monitor.multisite" || k === "reports.export",
);

export interface DefaultRole {
  key: RoleKey;
  name: string;
  description: string;
  idleTimeoutMinutes: number | null;
  permissions: PermissionKey[];
}

/** Permisos por defecto. El superadministrador puede ajustarlos desde la matriz de roles. */
export const DEFAULT_ROLES: DefaultRole[] = [
  {
    key: "SUPERADMIN",
    name: "Superadministrador",
    description: "Toda la organización, configuración global, usuarios y catálogos maestros.",
    idleTimeoutMinutes: 30,
    permissions: [...ALL_PERMISSION_KEYS],
  },
  {
    key: "SECURITY_MANAGER",
    name: "Responsable de Seguridad",
    description: "Uno o varios sitios: analítica, catálogos, lista restringida, excepciones y auditoría.",
    idleTimeoutMinutes: 30,
    permissions: ALL_PERMISSION_KEYS.filter(
      (k) => !["roles.manage", "settings.manage", "users.manage", "config.build"].includes(k),
    ),
  },
  {
    key: "SHIFT_SUPERVISOR",
    name: "Supervisor de turno",
    description: "Su sitio: monitor en vivo, excepciones en caseta, cierre de turno y consulta de registros.",
    idleTimeoutMinutes: 20,
    permissions: [
      "access.entry.create",
      "access.exit.create",
      "vehicle.entry.create",
      "cargo.entry.create",
      "inspection.create",
      "shift.handover",
      "shift.log",
      "inside.view",
      "pension.entry.create",
      "dockcall.attend",
      "shipping.view",
      "records.view",
      "record.edit.closed",
      "exception.authorize",
      "seal.release",
      "monitor.view",
      "alerts.view",
      "alerts.manage",
      "muster.run",
      "visit.preregister.any",
      "catalogs.view",
      "blacklist.view",
      "badges.manage",
      "reports.export",
      "devices.manage",
    ],
  },
  {
    key: "GUARD",
    name: "Oficial de caseta",
    description: "Solo sus casetas asignadas: registra entradas y salidas y consulta “dentro ahora”.",
    idleTimeoutMinutes: 15,
    permissions: [
      "access.entry.create",
      "access.exit.create",
      "vehicle.entry.create",
      "cargo.entry.create",
      "inspection.create",
      "shift.handover",
      "shift.log",
      "inside.view",
      "pension.entry.create",
      "dockcall.attend",
      "muster.run",
    ],
  },
  {
    key: "HOST",
    name: "Anfitrión",
    description: "Empleado que pre-registra y autoriza visitas a su nombre.",
    idleTimeoutMinutes: 30,
    permissions: ["visit.preregister"],
  },
  {
    key: "AUDITOR",
    name: "Auditor",
    description: "Solo lectura en todo, incluida la bitácora de auditoría.",
    idleTimeoutMinutes: 30,
    permissions: readOnly,
  },
  {
    key: "SHIPPING",
    name: "Embarques",
    description: "Su sitio: monitor de embarques y llamadas a andén de las unidades del patio pensión. Sin datos personales.",
    idleTimeoutMinutes: 30,
    permissions: ["shipping.view", "dockcall.request"],
  },
];
