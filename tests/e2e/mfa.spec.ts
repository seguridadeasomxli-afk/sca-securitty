import { expect, test } from "@playwright/test";
import { PASSWORD, sql } from "./helpers";

/**
 * SEC-007: un rol con MFA obligatorio sin factor queda confinado a la inscripción; registra
 * una passkey (autenticador virtual del navegador), genera códigos de recuperación y después
 * inicia sesión con la passkey.
 */
const USER = "supervisor.cua";

test.afterAll(async () => {
  await sql(`DELETE FROM webauthn_credentials WHERE "userId" = (SELECT id FROM users WHERE username = $1)`, [USER]);
  await sql(`DELETE FROM mfa_recovery_codes WHERE "userId" = (SELECT id FROM users WHERE username = $1)`, [USER]);
  await sql(`UPDATE users SET "totpEnabled" = true, "totpLastStep" = NULL WHERE username = $1`, [USER]);
});

test("criterio: inscripción obligatoria de passkey y acceso con ella", async ({ page }) => {
  await sql(`UPDATE users SET "totpEnabled" = false WHERE username = $1`, [USER]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  // Sin segundo factor: solo la pantalla de inscripción
  await page.goto("/login");
  await page.fill("#username", USER);
  await page.fill("#password", PASSWORD);
  await page.click("main button[type=submit]");
  await page.waitForURL(/\/seguridad\/inscripcion/);
  await page.goto("/monitor");
  await expect(page).toHaveURL(/\/seguridad\/inscripcion/);

  // Registra la passkey y genera códigos de recuperación (se muestran una vez)
  await page.getByLabel("Nombre de la passkey").fill("Tableta E2E");
  await page.getByRole("button", { name: "Agregar passkey" }).click();
  await expect(page.getByText("Passkey registrada.")).toBeVisible();
  await page.getByRole("button", { name: "Generar códigos de recuperación" }).click();
  await expect(page.getByTestId("recovery-codes").locator("li")).toHaveCount(10);
  await page.getByRole("link", { name: /Continuar/ }).click();
  await expect(page).not.toHaveURL(/inscripcion|login/);

  // Nuevo inicio de sesión: contraseña + passkey
  await page.click("header form button[type=submit]");
  await page.waitForURL(/login/);
  await page.fill("#username", USER);
  await page.fill("#password", PASSWORD);
  await page.click("main button[type=submit]");
  await expect(page.getByTestId("mfa-step")).toBeVisible();
  await page.getByRole("button", { name: /Usar passkey/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login") && !u.pathname.includes("inscripcion"));

  const audit = await sql<{ n: string }>(
    `SELECT count(*)::text AS n FROM audit_logs WHERE action = 'LOGIN' AND "entityId" = (SELECT id FROM users WHERE username = $1) AND after->>'mfa' = 'webauthn'`,
    [USER],
  );
  expect(Number(audit[0]!.n)).toBeGreaterThan(0);
});
