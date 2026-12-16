import { expect, test, type Page } from "@playwright/test";
import { login, PASSWORD, sql } from "./helpers";

/**
 * Ola 4.2 — ataques contra la app en marcha (build de producción): CSRF en route handlers y
 * Server Actions, fijación de sesión y enumeración de ids / cuentas.
 */
const EVIL = "https://malicioso.example";
const COOKIE = "sca.session";

async function sessionCookie(page: Page): Promise<string | undefined> {
  return (await page.context().cookies()).find((c) => c.name === COOKIE)?.value;
}

test("ataque CSRF: POST con Origin ajeno a las APIs de caseta y de autenticación se rechaza", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const req = page.request; // comparte las cookies de la sesión (como lo haría el navegador sin SameSite)
  const targets: { path: string; data: unknown }[] = [
    { path: "/api/caseta/sync", data: { kind: "employeeEntry" } },
    { path: "/api/caseta/latido", data: {} },
    { path: "/api/caseta/llave-cola", data: {} },
    { path: "/api/caseta/dispositivo/reto", data: {} },
    { path: "/api/auth/webauthn/opciones", data: {} },
  ];
  for (const t of targets) {
    const evil = await req.post(t.path, { data: t.data, headers: { origin: EVIL }, maxRedirects: 0 });
    expect(evil.status(), `${t.path} con Origin ajeno`).toBe(403);
    const noOrigin = await req.post(t.path, { data: t.data, headers: { origin: "null" }, maxRedirects: 0 });
    expect(noOrigin.status(), `${t.path} con Origin null`).toBe(403);
  }
});

test("ataque CSRF: una Server Action invocada desde otro origen no se ejecuta", async ({ page }) => {
  await login(page, "supervisor.mxl");
  // El botón «Salir» del encabezado es una Server Action: su id viaja en un campo oculto del formulario.
  const html = await (await page.request.get("/monitor")).text();
  const field = /name="(\$ACTION_ID_[0-9a-f]+)"/.exec(html)?.[1];
  expect(field, "id de la Server Action de «Salir» en el HTML").toBeTruthy();
  const post = (origin: string) =>
    page.request.post("/", { multipart: { [field!]: "" }, headers: { origin, accept: "text/x-component" }, maxRedirects: 0 });
  const evil = await post(EVIL);
  expect(evil.status()).toBeGreaterThanOrEqual(400);
  // La sesión sigue viva: la acción no corrió.
  const [row] = await sql<{ revoked: boolean }>(
    `SELECT "revokedAt" IS NOT NULL AS revoked FROM user_sessions s JOIN users u ON u.id = s."userId" WHERE u.username = 'supervisor.mxl' ORDER BY s."createdAt" DESC LIMIT 1`,
  );
  expect(row!.revoked).toBe(false);
  expect(await sessionCookie(page)).toBeTruthy(); // el JWT se re-emite en cada petición; el id de sesión del servidor es el que cuenta
  await page.goto("/monitor");
  await expect(page).toHaveURL(/\/monitor/);
  // Control positivo: la misma petición desde el origen propio sí cierra la sesión.
  const own = await post(new URL(page.url()).origin);
  expect(own.status()).toBeLessThan(400);
  const [after] = await sql<{ revoked: boolean }>(
    `SELECT "revokedAt" IS NOT NULL AS revoked FROM user_sessions s JOIN users u ON u.id = s."userId" WHERE u.username = 'supervisor.mxl' ORDER BY s."createdAt" DESC LIMIT 1`,
  );
  expect(after!.revoked).toBe(true);
});

test("ataque de fijación de sesión: la cookie plantada antes del login se reemplaza y no autentica", async ({ page, context, baseURL }) => {
  const planted = "eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0.plantada-por-el-atacante";
  await context.addCookies([{ name: COOKIE, value: planted, url: baseURL! }]);
  const anon = await page.request.get("/monitor", { maxRedirects: 0 });
  expect([302, 307]).toContain(anon.status());
  expect(anon.headers().location).toMatch(/\/login/);
  await login(page, "anfitrion.mxl");
  const fresh = await sessionCookie(page);
  expect(fresh).toBeTruthy();
  expect(fresh).not.toBe(planted);
  // Un segundo inicio de sesión del mismo usuario emite otro id: un id conocido de antemano nunca se reutiliza.
  const first = await sql<{ id: string }>(
    `SELECT s.id FROM user_sessions s JOIN users u ON u.id = s."userId" WHERE u.username = 'anfitrion.mxl' AND s."revokedAt" IS NULL ORDER BY s."createdAt" DESC LIMIT 1`,
  );
  await context.clearCookies();
  await login(page, "anfitrion.mxl");
  const second = await sql<{ id: string }>(
    `SELECT s.id FROM user_sessions s JOIN users u ON u.id = s."userId" WHERE u.username = 'anfitrion.mxl' AND s."revokedAt" IS NULL ORDER BY s."createdAt" DESC LIMIT 1`,
  );
  expect(second[0]!.id).not.toBe(first[0]!.id);
  expect(await sessionCookie(page)).not.toBe(fresh);
});

test("ataque de enumeración: un id ajeno y uno inexistente responden igual; el login no revela cuentas", async ({ page, browser }) => {
  await login(page, "supervisor.mxl");
  const [foreign] = await sql<{ id: string }>(
    `SELECT r.id FROM access_records r JOIN sites s ON s.id = r."siteId" WHERE s.code = 'TIJ' AND r."deletedAt" IS NULL LIMIT 1`,
  );
  const probe = async (path: string) => {
    const r = await page.request.get(path, { maxRedirects: 0 });
    const body = await r.text();
    const title = /<title>([^<]*)<\/title>/.exec(body)?.[1] ?? "";
    return { status: r.status(), title };
  };
  const a = await probe(`/registros/${foreign!.id}`);
  const b = await probe(`/registros/cmzzzzzzzzzzzzzzzzzzzzzzz`);
  expect(a.status).toBe(404);
  expect(a).toEqual(b);
  // Exportación de evacuación: mismo trato para ajeno e inexistente.
  const [muster] = await sql<{ id: string }>(`SELECT m.id FROM muster_events m JOIN sites s ON s.id = m."siteId" WHERE s.code = 'TIJ' LIMIT 1`);
  if (muster) {
    const pa = await page.request.get(`/api/evacuacion/${muster.id}/pdf`, { maxRedirects: 0 });
    const pb = await page.request.get(`/api/evacuacion/cmzzzzzzzzzzzzzzzzzzzzzzz/pdf`, { maxRedirects: 0 });
    expect(pa.status()).toBe(pb.status());
    expect(pa.status()).toBeGreaterThanOrEqual(400);
  }

  // Login: usuario inexistente y contraseña equivocada dan el mismo mensaje.
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const message = async (username: string, password: string) => {
    await p.goto("/login");
    await p.fill("#username", username);
    await p.fill("#password", password);
    await p.click("main button[type=submit]");
    const alert = p.locator('main div[role="alert"].text-destructive').first();
    await alert.waitFor();
    return (await alert.textContent())?.trim();
  };
  const unknown = await message("no.existe.e2e", PASSWORD);
  const wrong = await message("auditor", "NoEsLaContrasena9!");
  expect(unknown).toBeTruthy();
  expect(unknown).toBe(wrong);
  await ctx.close();
});
