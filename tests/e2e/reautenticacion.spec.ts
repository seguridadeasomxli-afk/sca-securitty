import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { demoTotp, login, sql } from "./helpers";

/** SEC-021: con la confirmación vencida (sesión de más de 15 min) se pide identidad otra vez. */
async function ageSessions(username: string) {
  await sql(`UPDATE user_sessions SET "reauthAt" = now() - interval '1 hour' WHERE "userId" = (SELECT id FROM users WHERE username = $1)`, [username]);
}

async function confirm(page: import("@playwright/test").Page, username: string) {
  await expect(page.getByRole("heading", { name: "Confirma tu identidad" })).toBeVisible();
  await sql(`UPDATE users SET "totpLastStep" = NULL WHERE username = $1`, [username]);
  await page.fill("#password", "Demo2026!");
  await page.fill("#code", demoTotp());
  await page.click("main button[type=submit]");
}

test("exportar con la confirmación vencida pide identidad y después descarga", async ({ page }) => {
  await login(page, "seguridad");
  await ageSessions("seguridad");
  await page.goto("/analitica");
  await page.click("[data-testid=export-xlsx]");
  await page.waitForURL(/\/seguridad\/confirmar/);

  // Ataque: contraseña correcta sin segundo factor no basta
  await page.fill("#password", "Demo2026!");
  await page.click("main button[type=submit]");
  await expect(page.getByText("No se pudo confirmar tu identidad")).toBeVisible();

  const downloading = page.waitForEvent("download");
  await confirm(page, "seguridad");
  await expect(page.getByRole("heading", { name: "Identidad confirmada" })).toBeVisible();
  const dl = await downloading;
  expect(readFileSync((await dl.path())!).subarray(0, 2).toString()).toBe("PK");

  // Dentro de la ventana de 15 min ya no se vuelve a pedir
  const [again] = await Promise.all([page.waitForEvent("download"), page.goto("/analitica").then(() => page.click("[data-testid=export-pdf]"))]);
  expect(again.suggestedFilename().endsWith(".pdf")).toBe(true);
});

test("guardar configuración con la confirmación vencida regresa a la página tras confirmar", async ({ page }) => {
  await login(page, "superadmin");
  await ageSessions("superadmin");
  await page.goto("/admin/configuracion");
  await page.locator("main button[type=submit]").last().click();
  await page.waitForURL(/\/seguridad\/confirmar/);
  await confirm(page, "superadmin");
  await page.waitForURL(/\/admin\/configuracion/);
  await page.locator("main button[type=submit]").last().click();
  await page.waitForURL(/\/admin\/configuracion\?/);
  expect(page.url()).not.toContain("confirmar");
});
