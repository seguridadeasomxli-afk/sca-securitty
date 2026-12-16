import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** SEC-012: encabezados de seguridad y CSP con nonce (prueba de que el ataque falla). */
test("CSP con nonce: los scripts de la app llevan el nonce y un script inyectado no se ejecuta", async ({ page, request }) => {
  const res = await request.get("/login");
  const csp = res.headers()["content-security-policy"] ?? "";
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce, "CSP sin nonce").toBeTruthy();
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(res.headers()["cross-origin-opener-policy"]).toBe("same-origin");
  expect(res.headers()["strict-transport-security"]).toContain("preload");
  expect(res.headers()["permissions-policy"]).toContain("camera=()");
  const html = await res.text();
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  expect(scripts.length).toBeGreaterThan(0);
  for (const s of scripts) expect(s, s).toContain(`nonce="${nonce}"`);

  // Ataque: XSS almacenado/reflejado simulado → se inyecta un <script> en el HTML real
  await page.route("**/login", async (route) => {
    const r = await route.fetch();
    const body = (await r.text()).replace("</body>", "<script>window.__pwned = 1</script></body>");
    await route.fulfill({ response: r, body });
  });
  const violations: string[] = [];
  page.on("console", (m) => m.type() === "error" && /Content Security Policy/i.test(m.text()) && violations.push(m.text()));
  await page.goto("/login");
  await expect(page.locator("input[name=username], #username").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(violations.length).toBeGreaterThan(0);
});

test("la cámara solo se permite en caseta", async ({ page }) => {
  await login(page, "guardia.mxl1");
  const caseta = await page.request.get("/caseta");
  expect(caseta.headers()["permissions-policy"]).toContain("camera=(self)");
  expect((await page.request.get("/registros")).headers()["permissions-policy"]).toContain("camera=()");
  const { request } = page.context();
  expect((await request.get("/offline.html")).headers()["content-security-policy"]).toContain("script-src 'self';");
});

/** SEC-027: un cuerpo más grande que el límite de la ruta se rechaza antes de leerlo. */
test("ataque: cuerpo enorme a una API pequeña recibe 413", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const big = await page.request.post("/api/caseta/latido", { data: "x".repeat(200 * 1024), headers: { "content-type": "text/plain" } });
  expect(big.status()).toBe(413);
  const sync = await page.request.post("/api/caseta/sync", { data: "x".repeat(3 * 1024 * 1024), headers: { "content-type": "application/json" } });
  expect(sync.status()).toBe(413);
});

/** SEC-016: cada respuesta lleva su ID de correlación; uno entrante malformado se reemplaza. */
test("ID de correlación en las respuestas", async ({ request }) => {
  const a = await request.get("/login");
  expect(a.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  const b = await request.get("/login", { headers: { "x-request-id": "lb-0001.trace" } });
  expect(b.headers()["x-request-id"]).toBe("lb-0001.trace");
  const c = await request.get("/login", { headers: { "x-request-id": "x" } });
  expect(c.headers()["x-request-id"]).not.toBe("x");
});
