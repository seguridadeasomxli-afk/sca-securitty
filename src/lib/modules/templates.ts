import type { ModuleState } from "./resolve";

/** Plantillas del sistema (no editables; se duplican). Se sincronizan en seed y `db:bootstrap`. */
export interface SystemTemplate {
  key: string;
  name: string;
  description: string;
  items: { moduleKey: string; state: ModuleState }[];
}

const on = (...keys: string[]) => keys.map((moduleKey) => ({ moduleKey, state: "ACTIVE" as const }));
const off = (...keys: string[]) => keys.map((moduleKey) => ({ moduleKey, state: "INACTIVE" as const }));

export const SYSTEM_TEMPLATES: readonly SystemTemplate[] = [
  {
    key: "caseta_peatonal",
    name: "Caseta solo peatonal",
    description: "Personas, gafetes, visitas y lista restringida; sin vehículos ni carga.",
    items: [...on("pedestrian", "badges", "visits", "blacklist", "shift", "shift_log"), ...off("light_vehicle", "utility", "cargo")],
  },
  {
    key: "caseta_carga",
    name: "Caseta de carga",
    description: "Tractos y remolques con sellos, inspección, andén y patio; sin peatones externos.",
    items: [...on("cargo", "shift", "shift_log"), ...off("pedestrian.entry.visitor", "pedestrian.entry.contractor", "visits", "light_vehicle", "utility")],
  },
  {
    key: "caseta_mixta",
    name: "Caseta mixta (todo activo)",
    description: "Deja activos todos los módulos de operación de caseta.",
    items: on("pedestrian", "light_vehicle", "utility", "cargo", "visits", "badges", "blacklist", "shift", "shift_log", "offline"),
  },
];
