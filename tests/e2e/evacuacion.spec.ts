import { expect, test } from "@playwright/test";
import { login, sql } from "./helpers";

test("criterio: la evacuación lista exactamente a las personas con entrada abierta", async ({ page }) => {
  await login(page, "supervisor.mxl");
  const [{ n }] = (await sql<{ n: string }>(
    `SELECT count(*) AS n FROM access_records r JOIN sites s ON s.id = r."siteId" WHERE s.code = 'MXL' AND r.status = 'OPEN' AND r."deletedAt" IS NULL`,
  )) as [{ n: string }];
  await page.goto("/monitor/evacuacion");
  const existing = page.locator("a:has-text('Evacuación en curso')");
  if (await existing.count()) {
    await existing.click();
  } else {
    await page.click("button:has-text('Iniciar evacuación')");
    await page.click("button:has-text('Sí, generar lista')");
  }
  await page.waitForURL((u) => /evacuacion\/c[a-z0-9]{20,}/.test(u.pathname));
  await expect(page.locator("[data-testid=muster]")).toBeVisible();
  expect(await page.locator("[data-testid=muster-total]").innerText()).toContain(String(n));
  await page.locator("[data-testid=muster-row] button:has-text('Presente')").first().click();
  await expect(page.locator("[data-testid=muster-present]")).toContainText("1");
  const id = new URL(page.url()).pathname.split("/").pop();
  const pdf = await page.request.get(`/api/evacuacion/${id}/pdf`);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  await page.click("button:has-text('Cerrar evacuación')");
  await page.fill("textarea", "Simulacro E2E");
  await page.click("button:has-text('Confirmar cierre')");
  await expect(page.locator("text=Cerrada").first()).toBeVisible();
});
