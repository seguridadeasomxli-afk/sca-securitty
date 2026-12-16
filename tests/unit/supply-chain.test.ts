/**
 * Compuertas de la cadena de suministro (SEC-019, D-S27): fallan si alguien agrega una acción
 * sin fijar por SHA, una imagen sin digest, un workflow sin permisos mínimos o con
 * `pull_request_target`, o una excepción de OSV sin declaración VEX ni fecha límite.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const WF_DIR = ".github/workflows";
const workflows = readdirSync(join(ROOT, WF_DIR)).filter((f) => /\.ya?ml$/.test(f));

export function unpinnedActions(yaml: string): string[] {
  return [...yaml.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)]
    .map((m) => m[1]!)
    .filter((u) => !u.startsWith("./") && !u.startsWith("docker://") && !/@[0-9a-f]{40}$/.test(u));
}

export function unpinnedImages(text: string): string[] {
  const refs = [
    ...[...text.matchAll(/^\s*image:\s*["']?([^\s"'#]+)/gm)].map((m) => m[1]!),
    ...[...text.matchAll(/^\s*(?:FROM|ARG\s+\w+_IMAGE=)\s*([^\s]+)/gim)].map((m) => m[1]!),
    ...[...text.matchAll(/^\s*\w+_IMAGE:\s*([^\s#]+)/gm)].map((m) => m[1]!),
  ];
  // sca-app / sca-backup se construyen en el repo (sus bases sí van por digest)
  return refs.filter((r) => !r.startsWith("$") && !/^sca-[a-z]+:/.test(r) && !/^[a-z]+$/.test(r) && !/@sha256:[0-9a-f]{64}$/.test(r) && !r.includes("${"));
}

describe("acciones de GitHub", () => {
  it("hay workflows de seguridad", () => expect(workflows).toEqual(expect.arrayContaining(["seguridad.yml", "codeql.yml", "zap.yml"])));
  for (const wf of workflows) {
    const y = read(`${WF_DIR}/${wf}`);
    it(`${wf}: toda acción fijada por SHA de commit`, () => expect(unpinnedActions(y)).toEqual([]));
    it(`${wf}: imágenes por digest`, () => expect(unpinnedImages(y)).toEqual([]));
    it(`${wf}: permisos mínimos y sin disparadores peligrosos`, () => {
      expect(y).toMatch(/^permissions:\s*\n\s+contents:\s*read\s*$/m);
      expect(y).not.toMatch(/^\s*-?\s*(pull_request_target|workflow_run)\s*:/m);
      expect(y).not.toMatch(/permissions:\s*write-all/);
    });
    it(`${wf}: checkout sin credenciales persistidas`, () => {
      const checkouts = y.match(/uses:\s*actions\/checkout@/g)?.length ?? 0;
      expect(y.match(/persist-credentials:\s*false/g)?.length ?? 0).toBe(checkouts);
    });
    it(`${wf}: ningún dato del evento interpolado en run:`, () => {
      expect(y).not.toMatch(/\$\{\{\s*github\.event\.(pull_request|issue|comment|head_commit|review)/);
      expect(y).not.toMatch(/\$\{\{\s*github\.head_ref/);
    });
  }
  it("ataque: detecta una acción por etiqueta móvil", () => {
    expect(unpinnedActions("steps:\n  - uses: actions/checkout@v4\n  - uses: x/y@3d3c42e5aac5ba805825da76410c181273ba90b1\n")).toEqual(["actions/checkout@v4"]);
  });
});

describe("imágenes de contenedor", () => {
  for (const f of ["Dockerfile", "deploy/backup/Dockerfile", "docker-compose.prod.yml", "docker-compose.yml"]) {
    it(`${f}: toda imagen fijada por digest`, () => expect(unpinnedImages(read(f))).toEqual([]));
  }
  it("ataque: detecta una imagen por etiqueta", () => {
    expect(unpinnedImages("services:\n  db:\n    image: postgres:16-alpine\n")).toEqual(["postgres:16-alpine"]);
    expect(unpinnedImages("FROM node:22\n")).toEqual(["node:22"]);
  });
});

describe("excepciones de vulnerabilidades", () => {
  const toml = read("osv-scanner.toml");
  const vex = JSON.parse(read("security/vex/sca.openvex.json")) as { statements: { vulnerability: { name: string }; status: string }[] };
  const ignored = [...toml.matchAll(/^\[\[IgnoredVulns\]\][\s\S]*?^id\s*=\s*"([^"]+)"[\s\S]*?^ignoreUntil\s*=\s*(\S+)/gm)].map((m) => ({ id: m[1]!, until: m[2]! }));
  it("cada excepción de OSV tiene fecha límite y no vence en más de 6 meses", () => {
    expect(ignored.length).toBe((toml.match(/\[\[IgnoredVulns\]\]/g) ?? []).length);
    for (const i of ignored) {
      const days = (new Date(i.until).getTime() - Date.now()) / 86_400_000;
      expect(days, `${i.id} vence en ${Math.round(days)} días`).toBeLessThanOrEqual(190);
    }
  });
  it("cada excepción de OSV tiene declaración VEX not_affected", () => {
    for (const i of ignored) {
      const s = vex.statements.find((x) => x.vulnerability.name === i.id);
      expect(s?.status, i.id).toBe("not_affected");
    }
  });
});

describe("proceso", () => {
  it("Dependabot cubre npm, respaldos, Docker, compose y acciones", () => {
    const d = read(".github/dependabot.yml");
    for (const e of ["npm", "docker", "docker-compose", "github-actions"]) expect(d).toMatch(new RegExp(`package-ecosystem: ${e}\\n`));
    expect(d).toContain('"/deploy/backup"');
  });
  it("plantilla de PR con lista de seguridad y CODEOWNERS sobre rutas sensibles", () => {
    expect(read(".github/pull_request_template.md")).toMatch(/Lista de verificación de seguridad/);
    const co = read(".github/CODEOWNERS");
    for (const p of ["/security/", "/.github/", "/src/lib/security/", "/prisma/sql/"]) expect(co).toContain(p);
  });
});

describe("SEC-031: métodos HTTP permitidos en el borde", () => {
  it("Caddy responde 405 a todo método que no sea GET, HEAD o POST", () => {
    const caddy = read("deploy/Caddyfile");
    expect(caddy).toMatch(/@metodo_no_permitido not method GET HEAD POST/);
    expect(caddy).toMatch(/respond @metodo_no_permitido "[^"]*" 405/);
  });

  it("ninguna ruta de la app exporta un método que el borde bloquearía", () => {
    const walk = (d: string): string[] => // relativo a ROOT
      readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    const routes = walk("src/app").filter((f) => f.endsWith("/route.ts"));
    const offenders = routes.filter((f) => /export\s+(async\s+)?(function|const)\s+(PUT|PATCH|DELETE|OPTIONS)\b/.test(read(f)));
    expect(offenders, "agrega el método al matcher de deploy/Caddyfile").toEqual([]);
  });
});
