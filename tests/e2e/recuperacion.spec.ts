import { expect, test } from "@playwright/test";
import { login, logout, sql } from "./helpers";

/** SEC-011 / SEC-026: recuperación de contraseña y archivos públicos de seguridad. */
test("pedir el enlace muestra el mismo mensaje exista o no la cuenta", async ({ page }) => {
  for (const who of ["anfitrion.mxl", "cuenta.que.no.existe"]) {
    await page.goto("/login");
    await page.getByRole("link", { name: "¿Olvidaste tu contraseña?" }).click();
    await page.waitForURL(/\/recuperar$/);
    await page.fill("#identifier", who);
    await page.click("main button[type=submit]");
    await expect(page.getByTestId("reset-requested")).toContainText("Si los datos corresponden a una cuenta activa");
  }
});

test("ataque: un enlace inventado o vencido no muestra el formulario", async ({ page }) => {
  await page.goto(`/recuperar/${"A".repeat(43)}`);
  await expect(page.getByTestId("reset-expired")).toBeVisible();
  await expect(page.locator("#password")).toHaveCount(0);
  expect(await page.evaluate(() => document.querySelector('meta[name="referrer"]')?.getAttribute("content"))).toBe("no-referrer");
});

test("security.txt y la política de divulgación son públicos", async ({ request }) => {
  const res = await request.get("/.well-known/security.txt");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/plain");
  const body = await res.text();
  expect(body).toMatch(/^Contact: (mailto:|https:\/\/)/m);
  expect(body).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T/m);
  const policy = await request.get("/divulgacion");
  expect(policy.status()).toBe(200);
  expect(await policy.text()).toContain("Política de divulgación");
});

test("el mismo navegador no cuenta como equipo nuevo; la cookie es httpOnly", async ({ page, context }) => {
  const count = async () => Number((await sql<{ n: string }>(`SELECT count(*) AS n FROM known_login_devices k JOIN users u ON u.id = k."userId" WHERE u.username = 'anfitrion.tij'`))[0]!.n);
  await login(page, "anfitrion.tij");
  const kd = (await context.cookies()).find((c) => c.name === "sca_kd");
  expect(kd?.httpOnly).toBe(true);
  const after1 = await count();
  await logout(page);
  await login(page, "anfitrion.tij");
  expect(await count()).toBe(after1);
});
