import { expect, test } from "@playwright/test";
import { login, logout, sql } from "./helpers";

/** SEC-006: la sesión vive en el servidor; una cookie copiada deja de servir al revocarla. */
const USER = "anfitrion.mxl";

test.beforeAll(async () => {
  await sql(`UPDATE user_sessions SET "revokedAt" = now(), "revokedReason" = 'admin' WHERE "userId" = (SELECT id FROM users WHERE username = $1) AND "revokedAt" IS NULL`, [USER]);
});

test("criterio: cerrar sesión invalida la cookie copiada y «cerrar las demás» expulsa otro equipo", async ({ browser }) => {
  // Equipo A inicia sesión; un atacante copia su cookie
  const a = await browser.newContext();
  const pageA = await a.newPage();
  await login(pageA, USER);
  const stolen = await a.cookies();
  expect(stolen.find((c) => c.name.endsWith("sca.session"))?.sameSite).toBe("Strict");

  const attacker = await browser.newContext();
  await attacker.addCookies(stolen);
  const pageX = await attacker.newPage();
  await pageX.goto("/perfil");
  await expect(pageX).toHaveURL(/\/perfil/); // la cookie robada funciona mientras la sesión vive

  // A cierra sesión: la cookie copiada ya no entra
  await logout(pageA);
  await pageX.goto("/perfil");
  await expect(pageX).toHaveURL(/\/login/);

  // Dos equipos legítimos: desde B se cierran las demás y A queda fuera
  await login(pageA, USER);
  const b = await browser.newContext();
  const pageB = await b.newPage();
  await login(pageB, USER);
  await pageB.goto("/perfil#sesiones");
  await expect(pageB.getByTestId("sessions-list").locator("li")).toHaveCount(2);
  await pageB.getByRole("button", { name: /Cerrar todas las demás/ }).click();
  await expect(pageB.getByText(/Se cerraron 1 sesiones/)).toBeVisible();
  await pageA.goto("/perfil");
  await expect(pageA).toHaveURL(/\/login/);
  await pageB.goto("/perfil");
  await expect(pageB).toHaveURL(/\/perfil/);

  await Promise.all([a.close(), b.close(), attacker.close()]);
});
