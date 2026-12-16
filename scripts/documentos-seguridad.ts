/**
 * Documentos de seguridad GENERADOS desde el código y la BD (ola 4.3, D-S30):
 *   security/docs/generados/PERMISOS.md         rol × permiso (src/lib/rbac)
 *   security/docs/generados/RUTAS.md            página / API / Server Action → guarda y permisos
 *   security/docs/generados/INVENTARIO_DATOS.md tablas, datos personales, cifrado, RLS, inmutabilidad
 *   security/MATRICES.xlsx                      todo lo anterior + matriz dinámica, ataques y hallazgos
 *
 * Uso:  npx tsx scripts/documentos-seguridad.ts           (escribe)
 *       npx tsx scripts/documentos-seguridad.ts --check   (falla si los .md no están al día)
 * Requiere la BD migrada (lee RLS y triggers del catálogo de PostgreSQL).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import pg from "pg";
import { PERMISSIONS, ALL_PERMISSION_KEYS } from "../src/lib/rbac/permissions";
import { DEFAULT_ROLES, ORG_WIDE_ROLES } from "../src/lib/rbac/roles";
import { ENCRYPTED_FIELDS } from "../src/lib/security/field-crypto";

if (existsSync(".env")) process.loadEnvFile(".env");
const ROOT = join(__dirname, "..");
const OUT = join(ROOT, "security/docs/generados");
const APP = join(ROOT, "src/app");
const CHECK = process.argv.includes("--check");
const HEADER = "<!-- Generado por scripts/documentos-seguridad.ts: no editar a mano. -->\n\n";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const rel = (f: string) => relative(APP, f).split("\\").join("/");
const esc = (s: string) => s.replace(/\|/g, "\\|");
const urlOf = (file: string) =>
  "/" +
  rel(file)
    .replace(/\/(page|route)\.tsx?$/, "")
    .replace(/^(page|route)\.tsx?$/, "")
    .split("/")
    .filter((s) => !/^\(.*\)$/.test(s))
    .join("/");

// ─── Permisos ────────────────────────────────────────────────────────────────
type Row = string[];
const roles = DEFAULT_ROLES;
const permRows: Row[] = ALL_PERMISSION_KEYS.map((k) => [
  k,
  PERMISSIONS[k].group,
  PERMISSIONS[k].description,
  ...roles.map((r) => (r.permissions.includes(k) ? "✔" : "")),
]);
const permHeader = ["Permiso", "Grupo", "Descripción", ...roles.map((r) => r.key)];

function permisosMd(): string {
  const lines = [
    "# Permisos por rol (generado desde el código)",
    "",
    "Fuente: `src/lib/rbac/permissions.ts` y `src/lib/rbac/roles.ts`. La compuerta de CI",
    "`tests/unit/authz-coverage.test.ts` compara esta matriz con `security/matriz-permisos.json`.",
    "",
    "## Roles",
    "",
    "| Rol | Nombre | Alcance | Permisos |",
    "|---|---|---|---|",
    ...roles.map((r) => `| ${r.key} | ${esc(r.name)} | ${ORG_WIDE_ROLES.has(r.key) ? "Organización" : "Sitios asignados"} | ${r.permissions.length} |`),
    "",
    "## Matriz rol × permiso",
    "",
    `| ${permHeader.join(" | ")} |`,
    `|${permHeader.map(() => "---").join("|")}|`,
    ...permRows.map((r) => `| ${r.map(esc).join(" | ")} |`),
    "",
  ];
  return HEADER + lines.join("\n");
}

// ─── Rutas ───────────────────────────────────────────────────────────────────
const GUARD_RE = /\b(requirePermission|requirePagePermission|requireWithQuota|getCurrentUser|getSessionUser|requireSessionUser|exportContext|checkSession|isValidTaskToken|recentAuthRedirect|requireRecentAuth)\s*\(/g;
const PERM_RE = /["'`]([a-z]+(?:\.[a-z]+)+)["'`]/g;
const files = walk(APP).filter((f) => /\.(ts|tsx)$/.test(f));

function guardsIn(src: string) {
  const guards = [...new Set([...src.matchAll(GUARD_RE)].map((m) => m[1]!))].sort();
  const perms = [...new Set([...src.matchAll(PERM_RE)].map((m) => m[1]!).filter((p) => p in PERMISSIONS))].sort();
  return { guards, perms };
}

const pageRows: Row[] = files
  .filter((f) => /\/page\.tsx$/.test(f))
  .map((f) => {
    const { guards, perms } = guardsIn(readFileSync(f, "utf8"));
    return [urlOf(f), rel(f), guards.join(", ") || "(layout / pública)", perms.join(", ")];
  })
  .sort((a, b) => a[0]!.localeCompare(b[0]!));

const apiRows: Row[] = files
  .filter((f) => /\/route\.ts$/.test(f))
  .map((f) => {
    const src = readFileSync(f, "utf8");
    const methods = [...src.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b|export\s+const\s+(GET|POST)\b/g)].map((m) => m[1] ?? m[2]);
    const { guards, perms } = guardsIn(src);
    const csrf = /isSameOrigin|requireSameOrigin/.test(src) ? "sí" : "";
    return [urlOf(f), [...new Set(methods)].join(", "), guards.join(", ") || "(pública)", perms.join(", "), csrf];
  })
  .sort((a, b) => a[0]!.localeCompare(b[0]!));

const actionRows: Row[] = files
  .filter((f) => /^\s*["']use server["']/m.test(readFileSync(f, "utf8")))
  .flatMap((f) => {
    const src = readFileSync(f, "utf8");
    const re = /^export\s+(?:async\s+)?function\s+(\w+)|^export\s+const\s+(\w+)\s*=/gm;
    const marks = [...src.matchAll(re)];
    return marks.map((m, i) => {
      const body = src.slice(m.index!, marks[i + 1]?.index ?? src.length);
      const { guards, perms } = guardsIn(body);
      return [rel(f), (m[1] ?? m[2])!, guards.join(", ") || "(ver ayudante del archivo / pública)", perms.join(", ")];
    });
  })
  .sort((a, b) => (a[0]! + a[1]).localeCompare(b[0]! + b[1]));

function table(header: string[], rows: Row[]): string[] {
  return [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`, ...rows.map((r) => `| ${r.map((c) => esc(c || "")).join(" | ")} |`)];
}

function rutasMd(): string {
  return (
    HEADER +
    [
      "# Rutas, APIs y Server Actions con su guarda (generado desde el código)",
      "",
      "Extraído de `src/app`. «Guardas» = funciones que validan sesión del servidor, MFA y permisos;",
      "«Permisos» = permisos citados en el archivo o función. La autorización por sitio y la prueba",
      "dinámica están en `security/EVIDENCIAS/ola4/matriz-autorizacion.md`.",
      "",
      `## Páginas (${pageRows.length})`,
      "",
      ...table(["URL", "Archivo", "Guardas", "Permisos"], pageRows),
      "",
      `## APIs (${apiRows.length})`,
      "",
      ...table(["URL", "Métodos", "Guardas", "Permisos", "Verifica origen"], apiRows),
      "",
      `## Server Actions (${actionRows.length})`,
      "",
      ...table(["Archivo", "Acción", "Guardas", "Permisos"], actionRows),
      "",
    ].join("\n")
  );
}

// ─── Inventario de datos ─────────────────────────────────────────────────────
const PERSONAL = /^(fullName|firstName|lastName|fullNameSnapshot|visitorName|email|visitorEmail|phone|idNumber|idType|licenseNumber|signature\w*|companionNames?|companions|plate|birth\w*|username|ip|userAgent|lastLoginIp)$/;
const PERSONAL_CTX: Record<string, string> = {
  fullName: "nombre",
  firstName: "nombre",
  lastName: "apellido",
  fullNameSnapshot: "nombre (copia en el registro)",
  visitorName: "nombre del visitante",
  email: "correo",
  visitorEmail: "correo del visitante",
  phone: "teléfono",
  idNumber: "número de identificación",
  idType: "tipo de identificación",
  licenseNumber: "licencia federal",
  plate: "placa",
  username: "usuario",
  ip: "dirección IP",
  userAgent: "navegador",
  lastLoginIp: "dirección IP",
  companions: "acompañantes",
  companionNames: "acompañantes",
};

interface DbInfo {
  rls: boolean;
  force: boolean;
  triggers: string[];
}

async function dbInfo(): Promise<Map<string, DbInfo>> {
  const url = (process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL ?? "").replace(/\?schema=public$/, "");
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    const { rows } = await c.query<{ t: string; rls: boolean; force: boolean; triggers: string[] | null }>(`
      SELECT c.relname AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
             array_agg(tg.tgname::text ORDER BY tg.tgname) FILTER (WHERE tg.tgname IS NOT NULL) AS triggers
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      LEFT JOIN pg_trigger tg ON tg.tgrelid = c.oid AND NOT tg.tgisinternal
      WHERE c.relkind = 'r' GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity`);
    return new Map(rows.map((r) => [r.t, { rls: r.rls, force: r.force, triggers: r.triggers ?? [] }]));
  } finally {
    await c.end();
  }
}

const IMMUTABLE_TRIGGER = /(immutable|no_update_delete|guard|no_truncate)$/;

function inventoryRows(db: Map<string, DbInfo>): Row[] {
  return Prisma.dmmf.datamodel.models
    .map((m) => {
      const table = m.dbName ?? m.name;
      const scalar = m.fields.filter((f) => f.kind === "scalar" || f.kind === "enum");
      const enc = ENCRYPTED_FIELDS[m.name] ?? {};
      const personal = scalar.filter((f) => PERSONAL.test(f.name) && !f.name.endsWith("Hash"));
      const info = db.get(table);
      const protections = (info?.triggers ?? []).filter((t) => IMMUTABLE_TRIGGER.test(t));
      return [
        table,
        m.name,
        scalar.some((f) => f.name === "siteId") ? "sí" : "",
        info?.rls ? (info.force ? "FORCE RLS" : "RLS") : "",
        personal.map((f) => (f.name in enc ? `${f.name} (cifrado${enc[f.name] ? " + índice ciego" : ""})` : f.name)).join(", "),
        [...new Set(personal.map((f) => PERSONAL_CTX[f.name] ?? (f.name.startsWith("signature") ? "firma (imagen)" : f.name)))].join(", "),
        protections.join(", "),
      ];
    })
    .sort((a, b) => a[0]!.localeCompare(b[0]!));
}

function inventarioMd(rows: Row[]): string {
  const withPersonal = rows.filter((r) => r[4]);
  return (
    HEADER +
    [
      "# Inventario de datos (generado desde el esquema y la BD)",
      "",
      "Fuente: modelo de Prisma (`prisma/schema.prisma`), campos cifrados de",
      "`src/lib/security/field-crypto.ts` (`ENCRYPTED_FIELDS`) y catálogo de PostgreSQL (RLS y triggers).",
      "Las evidencias (fotos de persona e identificación, firmas, fotos de sellos e inspección) viven",
      "fuera de la BD (disco o S3) y se referencian en `evidences`; su retención está en `security/docs/PIA.md`.",
      "",
      `- Tablas: ${rows.length}; con \`siteId\`: ${rows.filter((r) => r[2]).length}; con RLS: ${rows.filter((r) => r[3]).length}.`,
      `- Tablas con datos personales: ${withPersonal.length}; campos cifrados: ${Object.values(ENCRYPTED_FIELDS).reduce((n, f) => n + Object.keys(f).length, 0)}.`,
      "",
      ...table(["Tabla", "Modelo", "siteId", "Aislamiento por sitio", "Campos personales", "Categoría", "Triggers de integridad"], rows),
      "",
    ].join("\n")
  );
}

// ─── Excel ───────────────────────────────────────────────────────────────────
function mdTable(path: string, startsWith: string): Row[] {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, "utf8").split("\n");
  const i = lines.findIndex((l) => l.startsWith(startsWith));
  if (i < 0) return [];
  const out: Row[] = [];
  for (let j = i; j < lines.length && lines[j]!.startsWith("|"); j++) {
    if (/^\|[-| ]+\|$/.test(lines[j]!)) continue;
    out.push(lines[j]!.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|").replace(/`/g, "")));
  }
  return out;
}

async function excel(inventory: Row[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SCA";
  wb.created = new Date("2026-01-01T00:00:00Z");
  const sheet = (name: string, header: string[], rows: Row[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.addRow(header).font = { bold: true };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => {
      const max = Math.max(header[i]?.length ?? 8, ...rows.map((r) => String(r[i] ?? "").length));
      c.width = Math.min(60, Math.max(8, max + 2));
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  };
  sheet("Rol x permiso", permHeader, permRows);
  sheet("Páginas", ["URL", "Archivo", "Guardas", "Permisos"], pageRows);
  sheet("APIs", ["URL", "Métodos", "Guardas", "Permisos", "Verifica origen"], apiRows);
  sheet("Server Actions", ["Archivo", "Acción", "Guardas", "Permisos"], actionRows);
  const dyn = join(ROOT, "security/EVIDENCIAS/ola4/matriz-autorizacion.json");
  if (existsSync(dyn)) {
    const cells = JSON.parse(readFileSync(dyn, "utf8")) as { user: string; role: string; route: string; site: string; expected: string[]; got: string; status: number }[];
    sheet(
      "Rol x ruta x sitio",
      ["Usuario", "Rol", "Ruta", "Sitio del recurso", "Esperado", "Obtenido", "HTTP", "Resultado"],
      cells.map((c) => [c.user, c.role, c.route, c.site, c.expected.join(" / "), c.got, String(c.status), c.expected.includes(c.got) ? "OK" : "FALLA"]),
    );
  }
  const attacks = mdTable(join(ROOT, "security/EVIDENCIAS/ola4/pruebas-ataque.md"), "| Ataque");
  if (attacks.length) sheet("Ataques y pruebas", attacks[0]!, attacks.slice(1));
  const report = join(ROOT, "security/REPORTE_HALLAZGOS.md");
  const findings = [...mdTable(report, "| ID | Severidad | Estado | Control"), ...mdTable(report, "| ID | Severidad | Estado | Descripción").slice(1)];
  if (findings.length) sheet("Hallazgos", findings[0]!, findings.slice(1));
  sheet("Inventario de datos", ["Tabla", "Modelo", "siteId", "Aislamiento por sitio", "Campos personales", "Categoría", "Triggers de integridad"], inventory);
  await wb.xlsx.writeFile(join(ROOT, "security/MATRICES.xlsx"));
}

async function main() {
  const inventory = inventoryRows(await dbInfo());
  const docs: Record<string, string> = {
    "PERMISOS.md": permisosMd(),
    "RUTAS.md": rutasMd(),
    "INVENTARIO_DATOS.md": inventarioMd(inventory),
  };
  if (CHECK) {
    const stale = Object.entries(docs).filter(([f, c]) => !existsSync(join(OUT, f)) || readFileSync(join(OUT, f), "utf8") !== c);
    if (stale.length) {
      console.error(`Documentos desactualizados: ${stale.map(([f]) => f).join(", ")}. Corre: npx tsx scripts/documentos-seguridad.ts`);
      process.exit(1);
    }
    console.log("Documentos generados al día.");
    return;
  }
  mkdirSync(OUT, { recursive: true });
  for (const [f, c] of Object.entries(docs)) writeFileSync(join(OUT, f), c);
  await excel(inventory);
  console.log(`Escritos ${Object.keys(docs).length} documentos y security/MATRICES.xlsx`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
