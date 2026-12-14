import "server-only";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { ORG_WIDE_ROLES } from "@/lib/rbac/roles";

/** Catálogos necesarios para el formulario de usuario, filtrados por alcance del administrador. */
export async function loadUserFormData(actor: CurrentUser) {
  const siteWhere = { deletedAt: null, ...(actor.siteIds ? { id: { in: actor.siteIds } } : {}) };
  const [roles, sites, employees] = await Promise.all([
    prisma.role.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, key: true } }),
    prisma.site.findMany({
      where: siteWhere,
      orderBy: { name: "asc" },
      select: { id: true, name: true, checkpoints: { where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { code: "asc" } } },
    }),
    prisma.employee.findMany({
      where: { deletedAt: null, status: "ACTIVE", ...(actor.siteIds ? { siteId: { in: actor.siteIds } } : {}) },
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, employeeNumber: true },
    }),
  ]);
  return {
    roles: roles.filter((r) => r.key !== "SUPERADMIN" || actor.roleKey === "SUPERADMIN"),
    orgWideRoleIds: roles.filter((r) => ORG_WIDE_ROLES.has(r.key)).map((r) => r.id),
    sites,
    employees: employees.map((e) => ({ id: e.id, label: `${e.fullName} (${e.employeeNumber})` })),
  };
}
