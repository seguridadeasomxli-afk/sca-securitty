/**
 * Matriz de autorización como compuerta de CI (SEC-019, D-S27).
 * 1. Toda ruta de API y toda Server Action exportada pasa por una guarda de autenticación /
 *    permisos, salvo las públicas listadas aquí con su justificación.
 * 2. La matriz rol × permiso por defecto coincide con `security/matriz-permisos.json`: cualquier
 *    cambio de privilegios se ve en el PR y lo revisa seguridad (CODEOWNERS).
 *    Regenerar a propósito: UPDATE_AUTHZ_MATRIX=1 npx vitest run tests/unit/authz-coverage.test.ts
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES, ORG_WIDE_ROLES } from "@/lib/rbac/roles";
import { ALL_PERMISSION_KEYS } from "@/lib/rbac/permissions";

const ROOT = join(__dirname, "../..");
const APP = join(ROOT, "src/app");

/** Llamadas que autentican y/o autorizan (cada una valida la sesión del servidor). */
const GUARDS = [
  "requirePermission",
  "requirePagePermission",
  "requireWithQuota",
  "getCurrentUser",
  "getSessionUser",
  "requireSessionUser",
  "exportContext",
  "checkSession",
  "isValidTaskToken",
  "recentAuthRedirect",
];
const guardRe = new RegExp(`\\b(${GUARDS.join("|")})\\s*\\(`);

/** Rutas públicas revisadas: sin datos detrás (D-S23) y con límite de tasa donde aplica. */
const PUBLIC_ROUTES: Record<string, string> = {
  "api/health/route.ts": "healthcheck del contenedor, sin datos",
  "api/security-txt/route.ts": "/.well-known/security.txt (RFC 9116)",
  "api/auth/[...nextauth]/route.ts": "manejadores de Auth.js (login), con límites propios",
  "api/auth/webauthn/opciones/route.ts": "reto WebAuthn previo al login; mismo origen + límite por IP",
  "api/caseta/dispositivo/reto/route.ts": "reto de tableta previo al login; mismo origen + límite por IP",
};

/** Server Actions públicas revisadas (formularios previos al login). */
const PUBLIC_ACTIONS: Record<string, string> = {
  "(auth)/login/actions.ts#*": "inicio de sesión: mensajes genéricos, throttle y burnPasswordCheck",
  "(auth)/recuperar/actions.ts#*": "solicitud y consumo de restablecimiento: respuesta genérica, límites, token de un solo uso",
};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(APP).filter((f) => /\.(ts|tsx)$/.test(f));
const rel = (f: string) => relative(APP, f).split("\\").join("/");

/** Cuerpo de cada función exportada (hasta la siguiente exportación de nivel superior). */
function exportedFunctions(src: string, names: RegExp): { name: string; body: string }[] {
  const re = /^export\s+(?:async\s+)?function\s+(\w+)|^export\s+const\s+(\w+)\s*=/gm;
  const marks = [...src.matchAll(re)];
  return marks
    .map((m, i) => ({ name: (m[1] ?? m[2])!, body: src.slice(m.index!, marks[i + 1]?.index ?? src.length) }))
    .filter((f) => names.test(f.name));
}

/** Funciones locales que llaman a una guarda (p. ej. `async function guard() { … requirePermission … }`). */
function localGuardHelpers(src: string): string[] {
  return [...src.matchAll(/(?:async\s+)?function\s+(\w+)\s*\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)]
    .filter((m) => guardRe.test(m[2]!))
    .map((m) => m[1]!);
}

function isGuarded(body: string, helpers: string[]): boolean {
  if (guardRe.test(body)) return true;
  return helpers.some((h) => new RegExp(`\\b${h}\\s*\\(`).test(body));
}

describe("matriz de autorización: rutas de API", () => {
  const routes = files.filter((f) => /\/route\.ts$/.test(f));
  it("encuentra las rutas", () => expect(routes.length).toBeGreaterThan(10));
  for (const f of routes) {
    const name = rel(f);
    it(`${name} exige sesión/permiso o es pública revisada`, () => {
      const src = readFileSync(f, "utf8");
      if (PUBLIC_ROUTES[name]) return;
      const helpers = localGuardHelpers(src);
      const handlers = exportedFunctions(src, /^(GET|POST|PUT|PATCH|DELETE)$/);
      expect(handlers.length, "sin manejadores HTTP").toBeGreaterThan(0);
      for (const h of handlers) expect(isGuarded(h.body, helpers), `${name} ${h.name} sin guarda`).toBe(true);
    });
  }
  it("las rutas públicas listadas existen (la lista no se queda vieja)", () => {
    for (const p of Object.keys(PUBLIC_ROUTES)) expect(files.map(rel)).toContain(p);
  });
});

describe("matriz de autorización: Server Actions", () => {
  const actionFiles = files.filter((f) => /^\s*["']use server["']/.test(readFileSync(f, "utf8")));
  it("encuentra las Server Actions", () => expect(actionFiles.length).toBeGreaterThan(10));
  for (const f of actionFiles) {
    const name = rel(f);
    it(`${name}: cada acción exportada exige sesión/permiso`, () => {
      if (PUBLIC_ACTIONS[`${name}#*`]) return;
      const src = readFileSync(f, "utf8");
      const helpers = localGuardHelpers(src);
      for (const fn of exportedFunctions(src, /.*/)) {
        if (PUBLIC_ACTIONS[`${name}#${fn.name}`]) continue;
        expect(isGuarded(fn.body, helpers), `${name} → ${fn.name} sin guarda`).toBe(true);
      }
    });
  }
  it("las acciones públicas listadas existen", () => {
    for (const k of Object.keys(PUBLIC_ACTIONS)) expect(files.map(rel)).toContain(k.split("#")[0]);
  });
});

describe("matriz rol × permiso", () => {
  const matrix = {
    permissions: [...ALL_PERMISSION_KEYS].sort(),
    roles: Object.fromEntries(
      DEFAULT_ROLES.map((r) => [r.key, { orgWide: ORG_WIDE_ROLES.has(r.key), idleTimeoutMinutes: r.idleTimeoutMinutes, permissions: [...r.permissions].sort() }]),
    ),
  };
  const path = join(ROOT, "security/matriz-permisos.json");
  it("coincide con security/matriz-permisos.json (cambio de privilegios = revisión)", () => {
    const text = JSON.stringify(matrix, null, 2) + "\n";
    if (process.env.UPDATE_AUTHZ_MATRIX === "1") writeFileSync(path, text);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(matrix);
  });
  it("el oficial de caseta no administra, no exporta ni ve auditoría", () => {
    const guard = matrix.roles.GUARD!.permissions;
    for (const p of guard) expect(p).not.toMatch(/^(users|roles|settings|audit|privacy)\./);
    expect(guard).not.toContain("reports.export");
  });
  it("el auditor solo lee", () => {
    for (const p of matrix.roles.AUDITOR!.permissions) expect(p).toMatch(/\.view$|^monitor\.multisite$|^reports\.export$/);
  });
});
