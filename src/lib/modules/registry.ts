import type { PermissionKey } from "@/lib/rbac/permissions";

/**
 * Registro central de módulos y acciones (D-057, docs/CONFIGURACION_MODULOS.md §3).
 *
 * Fuente de verdad en código: el seed y `db:bootstrap` lo sincronizan a la tabla `modules`.
 * Las claves son INMUTABLES (se guardan en configuración, auditoría e historial): para retirar
 * una acción se borra de aquí y la sincronización la marca `retiredAt`, nunca se renombra.
 *
 * Módulo ≠ permiso: el permiso dice QUIÉN puede hacerlo; el módulo dice DÓNDE y CUÁNDO existe.
 * Una acción se puede usar solo si el usuario tiene alguno de sus permisos Y la acción está
 * activa en la cadena organización → sitio → caseta (ver resolve.ts).
 */

/** Hasta qué nivel de lugar se configura: los de caseta llegan a la caseta; los de sitio, al sitio. */
export type ModuleScope = "checkpoint" | "site";

export interface ModuleDef {
  key: string;
  parentKey: string | null;
  name: string;
  description: string;
  icon: string;
  sortOrder: number;
  scope: ModuleScope;
  /** Claves de acción que deben estar activas para que esta lo esté. */
  dependsOn: readonly string[];
  /** Basta con tener uno (vacío = no exige permiso propio). */
  permissions: readonly PermissionKey[];
  /** Obligatorio del sistema: nunca se apaga por sí solo (auditoría, controles CTPAT). */
  mandatory: boolean;
  /** Activo cuando nadie lo configuró. Todo lo existente nace activo (D-057). */
  defaultEnabled: boolean;
  /** Cierra registros abiertos (salidas): puede seguir permitida para lo abierto antes de desactivar. */
  closesOpen: boolean;
  /** Nota para la matriz (p. ej. por qué es obligatorio). */
  note?: string;
}

type ActionInput = {
  name: string;
  description?: string;
  permissions?: readonly PermissionKey[];
  dependsOn?: readonly string[];
  mandatory?: boolean;
  closesOpen?: boolean;
  defaultEnabled?: boolean;
  note?: string;
};

type ModuleInput = {
  name: string;
  description: string;
  icon: string;
  scope: ModuleScope;
  mandatory?: boolean;
  note?: string;
  actions: Record<string, ActionInput>;
};

const MODULES: Record<string, ModuleInput> = {
  pedestrian: {
    name: "Acceso peatonal",
    description: "Entradas y salidas de personas a pie.",
    icon: "footprints",
    scope: "checkpoint",
    actions: {
      "pedestrian.entry.employee": { name: "Entrada empleado", permissions: ["access.entry.create"] },
      "pedestrian.entry.visitor": { name: "Entrada visitante", permissions: ["access.entry.create"] },
      "pedestrian.entry.contractor": { name: "Entrada contratista", permissions: ["access.entry.create"] },
      "pedestrian.entry.supplier": { name: "Entrada proveedor", permissions: ["access.entry.create"] },
      "pedestrian.exit": { name: "Salida", permissions: ["access.exit.create"], closesOpen: true },
    },
  },
  light_vehicle: {
    name: "Vehículos ligeros",
    description: "Entradas y salidas de autos y camionetas de empleados y externos.",
    icon: "car",
    scope: "checkpoint",
    actions: {
      "light_vehicle.entry.employee": { name: "Entrada empleado", permissions: ["vehicle.entry.create"] },
      "light_vehicle.entry.visitor": { name: "Entrada visitante", permissions: ["vehicle.entry.create"] },
      "light_vehicle.entry.supplier": { name: "Entrada proveedor", permissions: ["vehicle.entry.create"] },
      "light_vehicle.entry.contractor": { name: "Entrada contratista", permissions: ["vehicle.entry.create"] },
      "light_vehicle.exit": { name: "Salida", permissions: ["vehicle.entry.create"], closesOpen: true },
    },
  },
  utility: {
    name: "Vehículos utilitarios",
    description: "Salida y regreso de vehículos de la empresa con kilometraje y combustible.",
    icon: "truck",
    scope: "checkpoint",
    actions: {
      "utility.departure": { name: "Salida (con kilometraje y combustible)", permissions: ["vehicle.entry.create"] },
      "utility.return": { name: "Regreso (con kilometraje y combustible)", permissions: ["vehicle.entry.create"], closesOpen: true },
    },
  },
  cargo: {
    name: "Transporte de carga",
    description: "Tractos y remolques: entrada, andén, sellos, inspección y salida.",
    icon: "container",
    scope: "checkpoint",
    actions: {
      "cargo.entry": { name: "Entrada tracto/remolque", permissions: ["cargo.entry.create"] },
      "cargo.dock": { name: "Operación en andén", permissions: ["cargo.entry.create"] },
      "cargo.exit": { name: "Salida", permissions: ["cargo.entry.create"], closesOpen: true },
      "cargo.seals": {
        name: "Registro de sellos",
        permissions: ["cargo.entry.create"],
        mandatory: true,
        note: "Control CTPAT: se apaga solo junto con todo el módulo de carga.",
      },
      "cargo.inspection": {
        name: "Inspección de 17 puntos",
        permissions: ["inspection.create"],
        mandatory: true,
        note: "Control CTPAT: se apaga solo junto con todo el módulo de carga.",
      },
      "cargo.yard": { name: "Drop & hook (patio)", permissions: ["cargo.entry.create"], dependsOn: ["cargo.entry"] },
    },
  },
  pension: {
    name: "Patio pensión",
    description: "Caseta del patio pensión, fuera de la planta: llegada con sellos, inventario, llamadas y salida (D-064).",
    icon: "parking",
    scope: "checkpoint",
    actions: {
      "pension.entry": { name: "Registrar llegada", permissions: ["pension.entry.create"], defaultEnabled: false },
      "pension.seals": {
        name: "Registro de sellos",
        permissions: ["pension.entry.create"],
        mandatory: true,
        note: "Control CTPAT: los sellos se comparan a ciegas al entrar por la caseta de carga.",
      },
      "pension.calls": { name: "Atender llamadas a andén", permissions: ["dockcall.attend"], defaultEnabled: false, closesOpen: true },
      "pension.exit": { name: "Salida sin llamada", permissions: ["pension.entry.create"], defaultEnabled: false, closesOpen: true },
    },
  },
  dock_calls: {
    name: "Llamadas a andén",
    description: "Embarques ve el patio pensión y los andenes y llama unidades a un andén (D-064).",
    icon: "megaphone",
    scope: "site",
    actions: {
      "dock_calls.view": { name: "Monitor de embarques", permissions: ["shipping.view"], defaultEnabled: false },
      "dock_calls.request": {
        name: "Llamar, cambiar andén y cancelar",
        permissions: ["dockcall.request"],
        dependsOn: ["dock_calls.view"],
        defaultEnabled: false,
      },
    },
  },
  visits: {
    name: "Pre-registro de visitas",
    description: "Citas con QR firmado creadas por anfitriones o recepción.",
    icon: "calendar",
    scope: "site",
    actions: {
      "visits.create": { name: "Crear cita", permissions: ["visit.preregister", "visit.preregister.any"] },
      "visits.qr": { name: "Validar QR en caseta", permissions: ["access.entry.create"], dependsOn: ["pedestrian.entry.visitor"] },
    },
  },
  badges: {
    name: "Gafetes",
    description: "Asignación y devolución de gafetes a externos.",
    icon: "badge",
    scope: "checkpoint",
    actions: {
      "badges.assign": { name: "Asignar", permissions: ["access.entry.create"] },
      "badges.return": { name: "Devolver", permissions: ["access.exit.create"], closesOpen: true },
      "badges.lost": { name: "Reportar extraviado", permissions: ["access.exit.create"], closesOpen: true },
    },
  },
  blacklist: {
    name: "Lista restringida",
    description: "Consulta y administración. La verificación en cada entrada es obligatoria y no se apaga.",
    icon: "ban",
    scope: "site",
    actions: {
      "blacklist.view": { name: "Consultar", permissions: ["blacklist.view"] },
      "blacklist.manage": { name: "Administrar", permissions: ["blacklist.manage"] },
    },
  },
  monitor: {
    name: "Monitor en vivo",
    description: "Ocupación en tiempo real y reporte de evacuación.",
    icon: "monitor",
    scope: "site",
    actions: {
      "monitor.site": { name: "Ver sitio", permissions: ["monitor.view"] },
      "monitor.multisite": { name: "Ver multi-sitio", permissions: ["monitor.multisite"], dependsOn: ["monitor.site"] },
      "monitor.muster": { name: "Reporte de evacuación", permissions: ["muster.run"] },
    },
  },
  analytics: {
    name: "Analítica",
    description: "Dashboard, exportaciones y reportes programados.",
    icon: "chart",
    scope: "site",
    actions: {
      "analytics.dashboard": { name: "Ver dashboard", permissions: ["analytics.view"] },
      "analytics.export": { name: "Exportar", permissions: ["reports.export"] },
      "analytics.schedule": { name: "Reportes programados", permissions: ["reports.schedule"], dependsOn: ["analytics.dashboard"] },
    },
  },
  shift: {
    name: "Cierre de turno",
    description: "Entrega de turno firmada por quien sale y quien entra.",
    icon: "handshake",
    scope: "checkpoint",
    actions: {
      "shift.handover.give": { name: "Entregar", permissions: ["shift.handover"] },
      "shift.handover.receive": { name: "Recibir", permissions: ["shift.handover"], dependsOn: ["shift.handover.give"] },
    },
  },
  shift_log: {
    name: "Bitácora de novedades",
    description: "Novedades del turno con foto.",
    icon: "clipboard",
    scope: "checkpoint",
    actions: {
      "shift_log.create": { name: "Registrar", permissions: ["shift.log"] },
      "shift_log.view": { name: "Consultar", permissions: ["shift.log"] },
    },
  },
  offline: {
    name: "Operación sin conexión",
    description: "La tableta encola registros de personas cuando no hay internet.",
    icon: "wifi-off",
    scope: "checkpoint",
    actions: {
      "offline.queue": { name: "Encolar sin conexión", note: "Lo encolado mientras estaba activo se acepta al sincronizar." },
    },
  },
  audit: {
    name: "Auditoría",
    description: "Bitácora encadenada de todos los cambios.",
    icon: "shield",
    scope: "site",
    mandatory: true,
    note: "Obligatorio del sistema.",
    actions: {
      "audit.view": { name: "Consultar bitácora", permissions: ["audit.view"], mandatory: true },
    },
  },
};

function build(): ModuleDef[] {
  const out: ModuleDef[] = [];
  let order = 0;
  for (const [key, m] of Object.entries(MODULES)) {
    order += 10;
    out.push({
      key,
      parentKey: null,
      name: m.name,
      description: m.description,
      icon: m.icon,
      sortOrder: order,
      scope: m.scope,
      dependsOn: [],
      permissions: [],
      mandatory: m.mandatory ?? false,
      defaultEnabled: true,
      closesOpen: false,
      note: m.note,
    });
    let sub = 0;
    for (const [akey, a] of Object.entries(m.actions)) {
      sub += 1;
      out.push({
        key: akey,
        parentKey: key,
        name: a.name,
        description: a.description ?? "",
        icon: m.icon,
        sortOrder: order + sub / 100,
        scope: m.scope,
        dependsOn: a.dependsOn ?? [],
        permissions: a.permissions ?? [],
        mandatory: a.mandatory ?? false,
        defaultEnabled: a.defaultEnabled ?? true,
        closesOpen: a.closesOpen ?? false,
        note: a.note,
      });
    }
  }
  return out;
}

export const MODULE_DEFS: readonly ModuleDef[] = build();
export const MODULE_BY_KEY: ReadonlyMap<string, ModuleDef> = new Map(MODULE_DEFS.map((m) => [m.key, m]));

export type ActionKey = string;

export function isModuleKey(key: string): boolean {
  return MODULE_BY_KEY.has(key);
}

/** Acciones (hojas) de un módulo, en orden. */
export function actionsOf(moduleKey: string): ModuleDef[] {
  return MODULE_DEFS.filter((m) => m.parentKey === moduleKey);
}

/** Módulos raíz, en orden. */
export function rootModules(): ModuleDef[] {
  return MODULE_DEFS.filter((m) => m.parentKey === null);
}

/** Cadena de la acción a la raíz: [acción, módulo]. */
export function lineage(key: string): ModuleDef[] {
  const out: ModuleDef[] = [];
  let cur = MODULE_BY_KEY.get(key);
  while (cur) {
    out.push(cur);
    cur = cur.parentKey ? MODULE_BY_KEY.get(cur.parentKey) : undefined;
  }
  return out;
}

/** Errores de forma del registro (las pruebas exigen lista vacía). */
export function registryProblems(defs: readonly ModuleDef[] = MODULE_DEFS): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const d of defs) {
    if (keys.has(d.key)) problems.push(`clave duplicada: ${d.key}`);
    keys.add(d.key);
    if (d.key.length > 80 || !d.key.split(".").every((part) => /^[a-z][a-z0-9_]*$/.test(part))) problems.push(`clave inválida: ${d.key}`);
    if (d.parentKey && !byKey.has(d.parentKey)) problems.push(`padre inexistente: ${d.key} → ${d.parentKey}`);
    if (d.parentKey && !d.key.startsWith(`${d.parentKey}.`)) problems.push(`la clave no cuelga de su módulo: ${d.key}`);
    for (const dep of d.dependsOn) {
      if (!byKey.has(dep)) problems.push(`dependencia inexistente: ${d.key} → ${dep}`);
      if (dep === d.key) problems.push(`dependencia circular: ${d.key}`);
    }
  }
  // Ciclos en dependencias
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (k: string, path: string[]) => {
    if (done.has(k)) return;
    if (visiting.has(k)) {
      problems.push(`ciclo de dependencias: ${[...path, k].join(" → ")}`);
      return;
    }
    visiting.add(k);
    for (const dep of byKey.get(k)?.dependsOn ?? []) visit(dep, [...path, k]);
    visiting.delete(k);
    done.add(k);
  };
  for (const d of defs) visit(d.key, []);
  return problems;
}
