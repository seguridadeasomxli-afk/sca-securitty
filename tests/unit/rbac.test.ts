import { describe, expect, it } from "vitest";
import { ALL_PERMISSION_KEYS, isPermissionKey } from "@/lib/rbac/permissions";
import { DEFAULT_ROLES, ORG_WIDE_ROLES, ROLE_KEYS } from "@/lib/rbac/roles";
import { canAccessSite, resolveSiteFilter, siteScopeWhere } from "@/lib/rbac/scope";

const role = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!;

describe("roles por defecto", () => {
  it("define los seis roles del requerimiento", () => {
    expect(DEFAULT_ROLES.map((r) => r.key).sort()).toEqual([...ROLE_KEYS].sort());
  });

  it("solo usa permisos existentes y sin duplicados", () => {
    for (const r of DEFAULT_ROLES) {
      expect(r.permissions.every(isPermissionKey)).toBe(true);
      expect(new Set(r.permissions).size).toBe(r.permissions.length);
    }
  });

  it("el superadministrador tiene todos los permisos", () => {
    expect(role("SUPERADMIN").permissions.length).toBe(ALL_PERMISSION_KEYS.length);
  });

  it("el guardia registra accesos pero no edita registros cerrados ni ve analítica", () => {
    const p = role("GUARD").permissions;
    expect(p).toContain("access.entry.create");
    expect(p).toContain("access.exit.create");
    expect(p).toContain("inside.view");
    expect(p).not.toContain("record.edit.closed");
    expect(p).not.toContain("analytics.view");
    expect(p).not.toContain("blacklist.manage");
  });

  it("el auditor es de solo lectura e incluye la bitácora", () => {
    const p = role("AUDITOR").permissions;
    expect(p).toContain("audit.view");
    expect(p.some((k) => /\.(create|manage|authorize|release|import|run|handover|log|preregister)/.test(k))).toBe(false);
  });

  it("el anfitrión solo pre-registra visitas", () => {
    expect(role("HOST").permissions).toEqual(["visit.preregister"]);
  });

  it("el supervisor autoriza excepciones y libera sellos", () => {
    expect(role("SHIFT_SUPERVISOR").permissions).toEqual(expect.arrayContaining(["exception.authorize", "seal.release", "record.edit.closed"]));
  });

  it("la caseta cierra sesión a los 15 minutos de inactividad", () => {
    expect(role("GUARD").idleTimeoutMinutes).toBe(15);
  });
});

describe("alcance por sitio", () => {
  const org = { siteIds: null };
  const scoped = { siteIds: ["mxl", "tij"] };

  it("los roles organizacionales ven todos los sitios", () => {
    expect(ORG_WIDE_ROLES.has("SUPERADMIN")).toBe(true);
    expect(ORG_WIDE_ROLES.has("AUDITOR")).toBe(true);
    expect(canAccessSite(org, "cua")).toBe(true);
    expect(siteScopeWhere(org)).toEqual({});
  });

  it("un usuario con sitios asignados solo accede a ellos", () => {
    expect(canAccessSite(scoped, "mxl")).toBe(true);
    expect(canAccessSite(scoped, "cua")).toBe(false);
    expect(siteScopeWhere(scoped)).toEqual({ siteId: { in: ["mxl", "tij"] } });
  });

  it("el filtro solicitado se intersecta con el alcance", () => {
    expect(resolveSiteFilter(scoped, "tij")).toEqual(["tij"]);
    expect(resolveSiteFilter(scoped, "cua")).toEqual([]);
    expect(resolveSiteFilter(scoped)).toEqual(["mxl", "tij"]);
    expect(resolveSiteFilter(org, "cua")).toEqual(["cua"]);
  });
});
