import type { PermissionKey } from "@/lib/rbac/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: "home" | "catalogs" | "users" | "roles" | "audit" | "settings" | "profile" | "blacklist";
  /** Visible si el usuario tiene al menos uno */
  anyOf?: PermissionKey[];
  section: "Operación" | "Administración" | "Cuenta";
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: "home", section: "Operación" },
  { href: "/catalogos", label: "Catálogos", icon: "catalogs", anyOf: ["catalogs.view"], section: "Operación" },
  { href: "/catalogos/lista-restringida", label: "Lista restringida", icon: "blacklist", anyOf: ["blacklist.view"], section: "Operación" },
  { href: "/admin/usuarios", label: "Usuarios", icon: "users", anyOf: ["users.manage"], section: "Administración" },
  { href: "/admin/roles", label: "Roles y permisos", icon: "roles", anyOf: ["roles.manage"], section: "Administración" },
  { href: "/admin/auditoria", label: "Auditoría", icon: "audit", anyOf: ["audit.view"], section: "Administración" },
  { href: "/admin/configuracion", label: "Configuración", icon: "settings", anyOf: ["settings.manage"], section: "Administración" },
  { href: "/perfil", label: "Mi perfil y seguridad", icon: "profile", section: "Cuenta" },
];

export function visibleNav(permissions: ReadonlySet<string>): NavItem[] {
  return NAV_ITEMS.filter((i) => !i.anyOf || i.anyOf.some((p) => permissions.has(p)));
}
