/**
 * Matriz dinámica rol × ruta × sitio (ola 4, SEC-019/D-S27 → D-S28).
 *
 * El registro de rutas se genera del código: cada `page.tsx` de `src/app/(app)` con su
 * `requirePagePermission("…")`, los catálogos desde `src/lib/catalogs/definitions.ts` y las APIs
 * GET con su permiso. Para cada rol demo (sesión real: contraseña, TOTP y tableta) se pide cada
 * ruta sin seguir redirecciones y se compara con lo esperado según `security/matriz-permisos.json`:
 *   - sin sesión → /login · sin permiso → /sin-acceso (o 403 en API)
 *   - con permiso → 200 (o reautenticación / elegir caseta)
 *   - rutas con [id]: recurso del sitio propio → 200; de otro sitio → 404 salvo roles con ese sitio.
 * Con MATRIZ_EVIDENCIA=1 escribe la matriz resultante en security/EVIDENCIAS/ola4/.
 */
import { expect, test, type APIRequestContext } from "@playwright/test";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { login, sql } from "./helpers";

const ROOT = join(__dirname, "../..");
const APP = join(ROOT, "src/app/(app)");
const matrix = JSON.parse(readFileSync(join(ROOT, "security/matriz-permisos.json"), "utf8")) as {
  roles: Record<string, { orgWide: boolean; permissions: string[] }>;
};

const USERS: { username: string; role: string; sites: string[] | null }[] = [
  { username: "superadmin", role: "SUPERADMIN", sites: null },
  { username: "auditor", role: "AUDITOR", sites: null },
  { username: "seguridad", role: "SECURITY_MANAGER", sites: ["MXL", "TIJ", "ENS", "CUA"] },
  { username: "supervisor.mxl", role: "SHIFT_SUPERVISOR", sites: ["MXL"] },
  { username: "anfitrion.mxl", role: "HOST", sites: ["MXL"] },
  { username: "guardia.mxl1", role: "GUARD", sites: ["MXL"] },
  { username: "embarques.mxl", role: "SHIPPING", sites: ["MXL"] },
];
const OWN = "MXL";
const FOREIGN = "TIJ";

// ---------------------------------------------------------------- registro de rutas
type Route = { path: string; permission: string | null; anyOf?: string[]; allOf?: string[]; entity?: string; kind: "page" | "api" };

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
}

const catalogDefs = (() => {
  const src = readFileSync(join(ROOT, "src/lib/catalogs/definitions.ts"), "utf8");
  return [...src.matchAll(/key: "([a-z-]+)",[\s\S]*?viewPermission: "([a-z.]+)",\s*managePermission: "([a-z.]+)"/g)].map((m) => ({
    key: m[1]!,
    view: m[2]!,
    manage: m[3]!,
  }));
})();

/** Tipo de entidad de cada segmento dinámico (para elegir un id del sitio propio y de otro). */
const ENTITY: Record<string, string> = {
  "registros/[id]": "access",
  "caseta/salida/[id]": "access",
  "registros/carga/[id]": "cargo",
  "caseta/carga/[id]": "cargo",
  "caseta/carga/[id]/salida": "cargo",
  "registros/vehiculos/[id]": "vehicle",
  "caseta/vehiculo/salida/[id]": "vehicle",
  "caseta/utilitario/regreso/[id]": "utility",
  "caseta/turno/[id]": "handover",
  "caseta/pension/[id]": "pension",
  "monitor/evacuacion/[id]": "muster",
  "alertas/[id]": "alert",
  "visitas/[id]": "visit",
  "gafetes/[employeeId]": "employee",
  "admin/usuarios/[id]": "user",
  "catalogos/[catalog]/[id]": "catalog-employee",
};

function pageRoutes(): Route[] {
  const out: Route[] = [];
  for (const f of walk(APP).filter((p) => p.endsWith("/page.tsx"))) {
    const rel = relative(APP, f).split("\\").join("/").replace(/\/?page\.tsx$/, "");
    if (rel === "sin-acceso") continue;
    const src = readFileSync(f, "utf8");
    if (rel.startsWith("catalogos/[catalog]")) continue; // se expanden abajo
    const m = /requirePagePermission\((?:"([a-z.]+)")?\)/.exec(src);
    const visitPerms = /permissions\.has\("visit\.preregister"\)/.test(src) ? ["visit.preregister", "visit.preregister.any"] : undefined;
    if (!m && !visitPerms) throw new Error(`Página sin guarda reconocible: ${rel}`);
    out.push({ path: `/${rel}`, permission: m?.[1] ?? null, anyOf: m ? undefined : visitPerms, entity: ENTITY[rel], kind: "page" });
  }
  for (const c of catalogDefs) {
    out.push({ path: `/catalogos/${c.key}`, permission: c.view, kind: "page" });
    out.push({ path: `/catalogos/${c.key}/nuevo`, permission: c.manage, kind: "page" });
  }
  // Catálogos de valores (C5): disponibilidad por caseta e importación Excel
  for (const k of ["tipos-identificacion", "motivos-visita", "tipos-movimiento", "tipos-operacion"]) {
    const c = catalogDefs.find((x) => x.key === k)!;
    out.push({ path: `/catalogos/${k}/disponibilidad`, permission: "config.view", kind: "page" });
    out.push({ path: `/catalogos/${k}/importar`, permission: c.manage, kind: "page" });
  }
  out.push({ path: "/catalogos/[catalog]/[id]", permission: catalogDefs.find((c) => c.key === "empleados")!.view, entity: "catalog-employee", kind: "page" });
  return out;
}

const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const API_ROUTES: Route[] = [
  { path: "/api/monitor", permission: "monitor.view", kind: "api" },
  { path: "/api/analitica/exportar?formato=xlsx", permission: null, allOf: ["analytics.view", "reports.export"], kind: "api" },
  { path: "/api/analitica/detalle?vista=personas&formato=xlsx", permission: null, allOf: ["analytics.view", "reports.export"], kind: "api" },
  { path: `/api/auditoria/exportar?desde=${yesterday}&hasta=${yesterday}`, permission: "audit.view", kind: "api" },
  { path: "/api/catalogos/empleados/plantilla", permission: "employees.import", kind: "api" },
  { path: "/api/catalogos/tipos-movimiento/excel?plantilla=1", permission: "catalogs.view", kind: "api" },
  { path: "/api/configuracion/reporte?formato=xlsx", permission: "config.view", kind: "api" },
  { path: "/api/evacuacion/[id]/pdf", permission: "muster.run", entity: "muster", kind: "api" },
];

// ---------------------------------------------------------------- recursos por sitio
async function siteId(code: string) {
  const [s] = await sql<{ id: string }>(`SELECT id FROM sites WHERE code = $1`, [code]);
  return s!.id;
}

const EMPTY_SUMMARY = {
  since: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  until: new Date(Date.now() - 86_400_000).toISOString(),
  movements: { personEntries: 0, personExits: 0, vehicleEntries: 0, vehicleExits: 0, cargoEntries: 0, cargoExits: 0, utilityDepartures: 0, utilityReturns: 0 },
  inside: { persons: {}, personsTotal: 0, vehicles: 0, cargo: 0, blocked: 0, yard: 0, utilitiesOut: 0 },
  badges: { assigned: [], notReturned: [], lostTotal: 0 },
  alerts: [],
  log: [],
};

/** El seed no trae entregas de turno ni evacuaciones: se crean una por sitio (idempotente, cerradas). */
async function ensureFixtures(code: string, sid: string) {
  const [admin] = await sql<{ id: string }>(`SELECT id FROM users WHERE username = 'superadmin'`);
  await sql(
    `INSERT INTO muster_events (id, "siteId", "startedById", "startedAt", "closedAt", notes)
     VALUES ($1, $2, $3, now() - interval '2 days', now() - interval '2 days' + interval '20 minutes', 'Simulacro (matriz de autorización)')
     ON CONFLICT (id) DO NOTHING`,
    [`matriz_muster_${code}`, sid, admin!.id],
  );
  const [cp] = await sql<{ id: string }>(`SELECT id FROM checkpoints WHERE "siteId" = $1 ORDER BY code LIMIT 1`, [sid]);
  await sql(
    `INSERT INTO shift_handovers (id, "checkpointId", "outgoingUserId", summary, notes, "outgoingSignedAt")
     VALUES ($1, $2, $3, $4::jsonb, 'Entrega (matriz de autorización)', now() - interval '1 day')
     ON CONFLICT (id) DO NOTHING`,
    [`matriz_handover_${code}`, cp!.id, admin!.id, JSON.stringify(EMPTY_SUMMARY)],
  );
  // Patio pensión: el seed solo tiene en MXL; un remolque ficticio por sitio para probar el acceso cruzado
  await sql(
    `INSERT INTO pension_stays (id, "clientId", "siteId", kind, "carrierSnapshot", "trailerEconomic", "movementTypeId", "operationTypeId",
       loaded, status, "arrivedAt", "arrivalCheckpointId", "arrivalUserId", "updatedAt")
     SELECT $1, $1, $2, 'TRAILER_ONLY', 'Transportes Matriz (ficticio)', 'MTZ-001', (SELECT id FROM movement_types WHERE code = 'LOAD'),
       (SELECT id FROM operation_types ORDER BY code LIMIT 1), false, 'IN_PENSION', now() - interval '1 hour', $3, $4, now()
     ON CONFLICT (id) DO NOTHING`,
    [`matriz_pension_${code}`, sid, cp!.id, admin!.id],
  );
}

async function entityId(entity: string, code: string): Promise<string> {
  const sid = await siteId(code);
  if (entity === "muster" || entity === "handover" || entity === "pension") await ensureFixtures(code, sid);
  const q: Record<string, [string, unknown[]]> = {
    access: [`SELECT id FROM access_records WHERE "siteId" = $1 AND "deletedAt" IS NULL ORDER BY "entryAt" DESC LIMIT 1`, [sid]],
    cargo: [`SELECT id FROM cargo_access WHERE "siteId" = $1 AND "deletedAt" IS NULL ORDER BY "entryAt" DESC LIMIT 1`, [sid]],
    vehicle: [`SELECT id FROM vehicle_access WHERE "siteId" = $1 AND "deletedAt" IS NULL ORDER BY "entryAt" DESC LIMIT 1`, [sid]],
    utility: [`SELECT id FROM utility_trips WHERE "siteId" = $1 ORDER BY "departedAt" DESC LIMIT 1`, [sid]],
    handover: [`SELECT h.id FROM shift_handovers h JOIN checkpoints c ON c.id = h."checkpointId" WHERE c."siteId" = $1 ORDER BY h."createdAt" DESC LIMIT 1`, [sid]],
    muster: [`SELECT id FROM muster_events WHERE "siteId" = $1 ORDER BY "startedAt" DESC LIMIT 1`, [sid]],
    pension: [`SELECT id FROM pension_stays WHERE "siteId" = $1 ORDER BY "arrivedAt" DESC LIMIT 1`, [sid]],
    alert: [`SELECT id FROM alerts WHERE "siteId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [sid]],
    // Cita del anfitrión demo en MXL (su alcance es «mis visitas»); en el otro sitio, cualquiera
    visit:
      code === OWN
        ? [`SELECT v.id FROM visits v JOIN users u ON u."employeeId" = v."hostEmployeeId" WHERE u.username = 'anfitrion.mxl' ORDER BY v."createdAt" DESC LIMIT 1`, []]
        : [`SELECT id FROM visits WHERE "siteId" = $1 ORDER BY "createdAt" DESC LIMIT 1`, [sid]],
    employee: [`SELECT id FROM employees WHERE "siteId" = $1 AND "deletedAt" IS NULL AND status = 'ACTIVE' LIMIT 1`, [sid]],
    "catalog-employee": [`SELECT id FROM employees WHERE "siteId" = $1 AND "deletedAt" IS NULL LIMIT 1`, [sid]],
    user: [
      `SELECT u.id FROM users u WHERE u."deletedAt" IS NULL AND EXISTS (SELECT 1 FROM user_sites us WHERE us."userId" = u.id AND us."siteId" = $1)
         AND NOT EXISTS (SELECT 1 FROM user_sites us WHERE us."userId" = u.id AND us."siteId" <> $1) ORDER BY u.username LIMIT 1`,
      [sid],
    ],
  };
  const [row] = await sql<{ id: string }>(...q[entity]!);
  if (!row) throw new Error(`Sin datos de ${entity} en ${code}`);
  return row.id;
}

// ---------------------------------------------------------------- clasificación
type Outcome = "ok" | "reauth" | "checkpoint" | "forbidden" | "notfound" | "login" | "error";

async function probe(req: APIRequestContext, url: string, kind: "page" | "api"): Promise<{ outcome: Outcome; status: number; location?: string }> {
  const r = await req.get(url, { maxRedirects: 0, failOnStatusCode: false, headers: kind === "page" ? { accept: "text/html" } : {} });
  const status = r.status();
  const location = r.headers()["location"];
  if (status >= 300 && status < 400 && location) {
    const p = new URL(location, "http://x").pathname;
    if (p.startsWith("/login")) return { outcome: "login", status, location };
    if (p.startsWith("/sin-acceso")) return { outcome: "forbidden", status, location };
    if (p.startsWith("/seguridad/confirmar")) return { outcome: "reauth", status, location };
    if (p === "/caseta") return { outcome: "checkpoint", status, location };
    // El inicio manda a cada rol a su pantalla principal (que se prueba por separado)
    if (new URL(url, "http://x").pathname === "/" && p.startsWith("/")) return { outcome: "ok", status, location };
    return { outcome: "error", status, location };
  }
  if (status === 200) {
    // Las páginas protegidas por sitio que niegan con notFound() en streaming responden 200
    // con la página 404; se reconoce por su contenido.
    if (kind === "page" && /NEXT_HTTP_ERROR_FALLBACK;404|<title>404/.test(await r.text())) return { outcome: "notfound", status };
    return { outcome: "ok", status };
  }
  if (status === 404) return { outcome: "notfound", status };
  if (status === 401) return { outcome: "login", status };
  if (status === 403) return { outcome: "forbidden", status };
  return { outcome: "error", status };
}

function has(role: string, route: Route): boolean {
  const perms = new Set(matrix.roles[role]!.permissions);
  if (route.anyOf) return route.anyOf.some((p) => perms.has(p));
  if (route.allOf) return route.allOf.every((p) => perms.has(p));
  return route.permission === null || perms.has(route.permission);
}

/** Pantallas que solo muestran registros de la caseta activa (no del sitio en general). */
const CHECKPOINT_BOUND = new Set(["/caseta/salida/[id]", "/caseta/carga/[id]", "/caseta/carga/[id]/salida", "/caseta/vehiculo/salida/[id]", "/caseta/utilitario/regreso/[id]", "/caseta/pension/[id]"]);

/** Resultados aceptables según el rol, el permiso y el sitio del recurso. */
function allowed(user: (typeof USERS)[number], route: Route, site: "own" | "foreign" | null): Outcome[] {
  if (!has(user.role, route)) return ["forbidden"];
  const seesForeign = user.sites === null || user.sites.includes(FOREIGN);
  // Sin acceso al sitio del recurso: 404 (nunca sus datos); en caseta, pedir caseta tampoco los muestra
  if (site === "foreign" && !seesForeign) return ["notfound", "checkpoint"];
  // Citas: sin «.any» solo las propias (la de MXL es del anfitrión demo)
  if (route.entity === "visit") {
    const any = matrix.roles[user.role]!.permissions.includes("visit.preregister.any");
    if (!any && user.username !== "anfitrion.mxl") return ["notfound"];
    if (!any && site === "foreign") return ["notfound"];
  }
  // Pantallas de caseta: ligadas a la caseta activa (registros de otro sitio → 404 aunque se vea el sitio)
  if (CHECKPOINT_BOUND.has(route.path) && site === "foreign") return ["notfound", "checkpoint"];
  return ["ok", "reauth", "checkpoint"];
}

// ---------------------------------------------------------------- pruebas
type Row = { user: string; role: string; route: string; site: string; expected: Outcome[]; got: Outcome; status: number; location?: string };
const results: Row[] = [];
const ROWS_FILE = join(ROOT, "test-results/matriz-resultados.jsonl");
function record(row: Row) {
  results.push(row);
  mkdirSync(join(ROOT, "test-results"), { recursive: true });
  appendFileSync(ROWS_FILE, JSON.stringify(row) + "\n");
}
const routes = [...pageRoutes(), ...API_ROUTES];
const ids = new Map<string, { own: string; foreign: string }>();

async function resolve(route: Route, site: "own" | "foreign" | null): Promise<string> {
  if (!route.entity || !site) return route.path;
  if (!ids.has(route.entity)) ids.set(route.entity, { own: await entityId(route.entity, OWN), foreign: await entityId(route.entity, FOREIGN) });
  const id = ids.get(route.entity)![site];
  return route.path.replace("[catalog]", "empleados").replace(/\[(id|employeeId)\]/, id);
}

test("sin sesión: toda página exige inicio de sesión y toda API responde 401", async ({ request }) => {
  if (existsSync(ROWS_FILE)) rmSync(ROWS_FILE);
  for (const route of routes) {
    const url = await resolve(route, route.entity ? "own" : null);
    const r = await probe(request, url, route.kind);
    record({ user: "(sin sesión)", role: "-", route: route.path, site: route.entity ? OWN : "-", expected: ["login"], got: r.outcome, status: r.status, location: r.location });
    expect.soft(r.outcome, `${url} → ${r.status} ${r.location ?? ""}`).toBe("login");
  }
});

for (const user of USERS) {
  test(`${user.role} (${user.username}): cada ruta según su permiso y sitio`, async ({ page }) => {
    test.setTimeout(300_000);
    await login(page, user.username);
    for (const route of routes) {
      for (const site of route.entity ? (["own", "foreign"] as const) : ([null] as const)) {
        const url = await resolve(route, site);
        const exp = allowed(user, route, site);
        const r = await probe(page.request, url, route.kind);
        record({ user: user.username, role: user.role, route: route.path, site: site === null ? "-" : site === "own" ? OWN : FOREIGN, expected: exp, got: r.outcome, status: r.status, location: r.location });
        expect.soft(exp, `${user.username} ${url} → ${r.outcome} (${r.status} ${r.location ?? ""}); esperado ${exp.join("|")}`).toContain(r.outcome);
      }
    }
  });
}

test("informe de la matriz (todas las celdas como se esperaba)", () => {
  const all = readFileSync(ROWS_FILE, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Row);
  const failed = all.filter((r) => !r.expected.includes(r.got));
  writeFileSync(join(ROOT, "test-results/matriz-fallas.json"), JSON.stringify(failed, null, 1));
  expect(all.length).toBeGreaterThan(500);
  if (process.env.MATRIZ_EVIDENCIA === "1") writeEvidence(all);
  expect(failed, "celdas de la matriz distintas a lo esperado (ver test-results/matriz-fallas.json)").toEqual([]);
});

function writeEvidence(results: Row[]) {
  const dir = join(ROOT, "security/EVIDENCIAS/ola4");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "matriz-autorizacion.json"), JSON.stringify(results, null, 1) + "\n");
  const users = ["(sin sesión)", ...USERS.map((u) => u.username)];
  const keys = [...new Set(results.map((r) => `${r.route}|${r.site}`))];
  const cell = (u: string, k: string) => {
    const r = results.find((x) => x.user === u && `${x.route}|${x.site}` === k);
    if (!r) return "";
    const mark: Record<Outcome, string> = { ok: "✅", reauth: "✅🔐", checkpoint: "➡️caseta", forbidden: "⛔", notfound: "🚫404", login: "🔑", error: "❗" };
    return (r.expected.includes(r.got) ? "" : "**FALLA** ") + mark[r.got];
  };
  const fails = results.filter((r) => !r.expected.includes(r.got)).length;
  const md = [
    "# Matriz dinámica de autorización (rol × ruta × sitio)",
    "",
    `Generada por \`tests/e2e/matriz-autorizacion.spec.ts\` contra la app en ejecución. Casos: ${results.length}; fallas: ${fails}.`,
    "Leyenda: ✅ acceso · ✅🔐 acceso tras reautenticación · ➡️caseta pide elegir caseta (sin datos) · ⛔ sin permiso (/sin-acceso o 403) · 🚫404 recurso de otro sitio negado · 🔑 exige sesión.",
    `Sitio propio de los roles limitados: ${OWN}; recurso ajeno: ${FOREIGN}.`,
    "",
    `| Ruta | Sitio del recurso | ${users.join(" | ")} |`,
    `|---|---|${users.map(() => "---").join("|")}|`,
    ...keys.map((k) => {
      const [route, site] = k.split("|");
      return `| \`${route}\` | ${site} | ${users.map((u) => cell(u, k)).join(" | ")} |`;
    }),
    "",
  ].join("\n");
  writeFileSync(join(dir, "matriz-autorizacion.md"), md);
}
