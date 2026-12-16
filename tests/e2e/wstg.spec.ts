import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { expect, test, type APIResponse } from "@playwright/test";
import { login } from "./helpers";

/**
 * Pentest interno OWASP WSTG v4.2 automatizado (ola 4.3, `security/docs/PENTEST.md`).
 * Cada caso lleva su id WSTG; con WSTG_EVIDENCIA=1 escribe el resultado en
 * security/EVIDENCIAS/ola4/pentest-wstg.json (lo resume PENTEST.md).
 */
// Se acumula en un archivo: Playwright reinicia el worker tras una falla y la memoria se pierde.
const JSONL = "test-results/wstg.jsonl";
const record = (id: string, title: string, result: string) => {
  mkdirSync("test-results", { recursive: true });
  appendFileSync(JSONL, JSON.stringify({ id, title, result }) + "\n");
};
const EVIL = "https://malicioso.example";

test.afterAll(() => {
  if (process.env.WSTG_EVIDENCIA !== "1") return;
  if (!existsSync(JSONL)) return;
  const byId = new Map<string, { id: string; title: string; result: string }>();
  for (const l of readFileSync(JSONL, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(l) as { id: string; title: string; result: string };
    byId.set(r.id, r);
  }
  const results = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  mkdirSync("security/EVIDENCIAS/ola4", { recursive: true });
  writeFileSync("security/EVIDENCIAS/ola4/pentest-wstg.json", JSON.stringify({ fecha: new Date().toISOString().slice(0, 10), resultados: results }, null, 1) + "\n");
});

test("WSTG-INFO-02 / CONF-04 / CONF-05: sin huellas del servidor, archivos internos ni source maps", async ({ request }) => {
  rmSync(JSONL, { force: true });
  const home = await request.get("/login");
  expect(home.headers()["x-powered-by"]).toBeUndefined();
  expect(home.headers()["server"] ?? "").not.toMatch(/next|node|express/i);
  record("WSTG-INFO-02", "Huella del servidor", `x-powered-by ausente; server=${home.headers()["server"] ?? "(ausente)"}`);

  const internal = ["/.env", "/.env.example", "/.git/config", "/.git/HEAD", "/package.json", "/prisma/schema.prisma", "/next.config.ts", "/.next/BUILD_ID", "/docker-compose.yml", "/server.js", "/backup.sql"];
  for (const p of internal) {
    const r = await request.get(p, { maxRedirects: 0 });
    expect([302, 307, 404], `${p} → ${r.status()}`).toContain(r.status());
    expect(await r.text()).not.toMatch(/AUTH_SECRET|DATABASE_URL|\[core\]|"dependencies"/);
  }
  record("WSTG-CONF-04", "Archivos de respaldo, configuración y repositorio", `${internal.length} rutas sin contenido (404 o redirección al login)`);

  const html = await home.text();
  const chunks = [...html.matchAll(/src="(\/_next\/static\/[^"]+\.js)"/g)].map((m) => m[1]!).slice(0, 5);
  expect(chunks.length).toBeGreaterThan(0);
  for (const c of chunks) {
    const js = await (await request.get(c)).text();
    expect(js).not.toMatch(/sourceMappingURL=/);
    expect((await request.get(`${c}.map`)).status()).toBe(404);
  }
  record("WSTG-CONF-05", "Source maps y comentarios", `${chunks.length} chunks sin sourceMappingURL; .map → 404`);
});

test("WSTG-CONF-06: métodos HTTP no esperados", async ({ request }) => {
  const trace = await request.fetch("/login", { method: "TRACE" });
  expect(trace.status()).not.toBe(200);
  const del = await request.fetch("/api/monitor", { method: "DELETE", maxRedirects: 0 });
  expect([302, 307, 401, 403, 404, 405]).toContain(del.status());
  const put = await request.fetch("/api/caseta/sync", { method: "PUT", data: "{}", maxRedirects: 0 });
  expect([302, 307, 401, 403, 404, 405]).toContain(put.status());
  record("WSTG-CONF-06", "Métodos HTTP", `TRACE ${trace.status()}, DELETE /api/monitor ${del.status()}, PUT /api/caseta/sync ${put.status()}`);
});

test("WSTG-CONF-07 / CONF-12 / CLNT-09: HSTS, CSP y anti-clickjacking", async ({ request }) => {
  const r = await request.get("/login");
  const h = r.headers();
  expect(h["strict-transport-security"]).toMatch(/max-age=\d{8,}/);
  expect(h["content-security-policy"]).toMatch(/frame-ancestors 'none'/);
  expect(h["content-security-policy"]).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  record("WSTG-CONF-07", "HSTS", h["strict-transport-security"]!);
  record("WSTG-CONF-12", "Content Security Policy", "nonce por petición, sin unsafe-inline en scripts");
  record("WSTG-CLNT-09", "Clickjacking", "frame-ancestors 'none' + X-Frame-Options DENY");
});

test("WSTG-SESS-02 / ATHN-06: banderas de cookie y caché de páginas autenticadas", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const cookie = (await page.context().cookies()).find((c) => /sca\.session$/.test(c.name))!;
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe("Strict");
  record("WSTG-SESS-02", "Atributos de cookie", `HttpOnly, SameSite=${cookie.sameSite}; con HTTPS prefijo __Host- y Secure (tests/security/sessions.test.ts)`);
  const r = await page.request.get("/registros");
  expect(r.headers()["cache-control"] ?? "").toMatch(/no-store|private/);
  const api = await page.request.get("/api/monitor");
  expect(api.headers()["cache-control"] ?? "").toMatch(/no-store|private|no-cache/);
  record("WSTG-ATHN-06", "Caché del navegador", `página: ${r.headers()["cache-control"]}; API: ${api.headers()["cache-control"]}`);
});

test("WSTG-CLNT-04: redirección abierta tras el login", async ({ page }) => {
  await page.goto(`/login?callbackUrl=${encodeURIComponent(EVIL + "/robar")}`);
  await page.fill("#username", "anfitrion.mxl");
  await page.fill("#password", "Demo2026!");
  await page.click("main button[type=submit]");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  expect(new URL(page.url()).host).not.toBe("malicioso.example");
  for (const target of ["//malicioso.example", "/\\malicioso.example", "https:malicioso.example"]) {
    await page.goto(`/seguridad/confirmar?next=${encodeURIComponent(target)}`);
    const next = await page.locator('input[name="next"]').first().getAttribute("value").catch(() => null);
    if (next !== null) expect(next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")).toBe(true);
  }
  record("WSTG-CLNT-04", "Redirección abierta", "callbackUrl externo ignorado; next de reautenticación solo rutas internas (safeNext)");
});

test("WSTG-INPV-01 / INPV-05 / ATHZ-01: XSS reflejado, inyección SQL y recorrido de rutas", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const payload = `"><script>window.__xss=1</script><img src=x onerror=alert(1)>`;
  const r = await page.request.get(`/registros?q=${encodeURIComponent(payload)}`);
  expect(r.status()).toBe(200);
  const body = await r.text();
  expect(body).not.toContain("<script>window.__xss=1</script>");
  expect(body).not.toContain("<img src=x onerror=alert(1)>");
  await page.goto(`/registros?q=${encodeURIComponent(payload)}`);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  record("WSTG-INPV-01", "XSS reflejado", "carga en ?q escapada por React; sin ejecución (CSP de respaldo)");

  const sqli = ["' OR '1'='1", "'; DROP TABLE access_records;--", "1' UNION SELECT password_hash FROM users--", "\\'; SELECT pg_sleep(5);--"];
  for (const q of sqli) {
    const t0 = Date.now();
    const res = await page.request.get(`/registros?q=${encodeURIComponent(q)}`);
    expect(res.status(), q).toBe(200);
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(await res.text()).not.toMatch(/PrismaClient|syntax error at or near|unterminated quoted string|ERROR: /i);
  }
  record("WSTG-INPV-05", "Inyección SQL", `${sqli.length} cargas en búsqueda: 200, sin errores ni retrasos (consultas parametrizadas; regla Semgrep raw-sql-unsafe)`);

  const traversal = ["/api/evidencias/..%2f..%2f..%2fetc%2fpasswd?e=9999999999999&s=x", "/api/evidencias/%2e%2e%2f%2e%2e%2fpackage.json?e=1&s=x", "/api/evidencias/....//....//etc/passwd"];
  for (const p of traversal) {
    const res: APIResponse = await page.request.get(p); // Next normaliza «//» con 308: se sigue hasta el final
    expect(res.status(), p).toBeGreaterThanOrEqual(400);
    expect(await res.text()).not.toMatch(/root:x:0|"dependencies"/);
  }
  record("WSTG-ATHZ-01", "Recorrido de directorios", "ids de evidencia con ../ → 4xx; la llave del objeto sale de la BD, nunca de la URL");
});

test("WSTG-ERRH-01 / ERRH-02: los errores no filtran detalles internos", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const notFound = await page.request.get("/no-existe-esta-ruta");
  expect(notFound.status()).toBe(404);
  const bad = await page.request.post("/api/caseta/sync", { data: "{malformado", headers: { "content-type": "application/json", origin: new URL(page.url()).origin } });
  expect(bad.status()).toBeGreaterThanOrEqual(400);
  const bodies = [await notFound.text(), await bad.text()];
  for (const b of bodies) expect(b).not.toMatch(/\n\s+at [\w.<>]+ \(|node_modules|\/home\/|PrismaClient/);
  record("WSTG-ERRH-01", "Manejo de errores", "404 y cuerpo malformado sin trazas, rutas ni versiones; errores con requestId (D-S22)");
});
