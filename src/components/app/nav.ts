import type { PermissionKey } from "@/lib/rbac/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: "home" | "catalogs" | "users" | "roles" | "audit" | "settings" | "profile" | "blacklist" | "caseta" | "visits" | "records" | "bell" | "monitor" | "alerts" | "analytics" | "reports" | "privacy" | "tablet" | "modules" | "fields" | "shipping";
  /** Visible si el usuario tiene al menos uno */
  anyOf?: PermissionKey[];
  /** Acción de sitio del registro de módulos: se oculta si no está activa en ningún sitio del usuario. */
  module?: string;
  section: "Operación" | "Administración" | "Cuenta";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: "home", section: "Operación" },
  { href: "/caseta", label: "Caseta", icon: "caseta", anyOf: ["access.entry.create", "access.exit.create", "vehicle.entry.create", "cargo.entry.create", "pension.entry.create"], section: "Operación" },
  { href: "/monitor", label: "Monitor en vivo", icon: "monitor", anyOf: ["monitor.view"], module: "monitor.site", section: "Operación" },
  { href: "/embarques", label: "Monitor de embarques", icon: "shipping", anyOf: ["shipping.view"], module: "dock_calls.view", section: "Operación" },
  { href: "/alertas", label: "Alertas", icon: "alerts", anyOf: ["alerts.view"], section: "Operación" },
  { href: "/visitas", label: "Visitas y citas", icon: "visits", anyOf: ["visit.preregister", "visit.preregister.any"], module: "visits.create", section: "Operación" },
  { href: "/registros", label: "Registros de acceso", icon: "records", anyOf: ["records.view"], section: "Operación" },
  { href: "/analitica", label: "Analítica", icon: "analytics", anyOf: ["analytics.view"], module: "analytics.dashboard", section: "Operación" },
  { href: "/analitica/reportes", label: "Reportes programados", icon: "reports", anyOf: ["reports.schedule"], module: "analytics.schedule", section: "Operación" },
  { href: "/catalogos", label: "Catálogos", icon: "catalogs", anyOf: ["catalogs.view"], section: "Operación" },
  { href: "/catalogos/lista-restringida", label: "Lista restringida", icon: "blacklist", anyOf: ["blacklist.view"], module: "blacklist.view", section: "Operación" },
  { href: "/admin/usuarios", label: "Usuarios", icon: "users", anyOf: ["users.manage"], section: "Administración" },
  { href: "/admin/roles", label: "Roles y permisos", icon: "roles", anyOf: ["roles.manage"], section: "Administración" },
  { href: "/admin/dispositivos", label: "Tabletas de caseta", icon: "tablet", anyOf: ["devices.manage"], section: "Administración" },
  { href: "/admin/auditoria", label: "Auditoría", icon: "audit", anyOf: ["audit.view"], section: "Administración" },
  { href: "/admin/configuracion", label: "Configuración", icon: "settings", anyOf: ["settings.manage"], section: "Administración" },
  { href: "/admin/modulos", label: "Módulos y acciones", icon: "modules", anyOf: ["config.view"], section: "Administración" },
  { href: "/admin/catalogos-personalizados", label: "Catálogos personalizados", icon: "catalogs", anyOf: ["config.view"], section: "Administración" },
  { href: "/admin/campos-personalizados", label: "Campos personalizados", icon: "fields", anyOf: ["config.view"], section: "Administración" },
  { href: "/admin/privacidad", label: "Privacidad (ARCO)", icon: "privacy", anyOf: ["privacy.manage"], section: "Administración" },
  { href: "/notificaciones", label: "Notificaciones", icon: "bell", section: "Cuenta" },
  { href: "/perfil", label: "Mi perfil y seguridad", icon: "profile", section: "Cuenta" },
];

export function visibleNav(permissions: ReadonlySet<string>, modulesOn?: ReadonlySet<string>): NavItem[] {
  return NAV_ITEMS.filter((i) => (!i.anyOf || i.anyOf.some((p) => permissions.has(p))) && (!i.module || !modulesOn || modulesOn.has(i.module)));
}

/** Acciones de módulo que usa la navegación. */
export const NAV_MODULES = [...new Set(NAV_ITEMS.flatMap((i) => (i.module ? [i.module] : [])))];
