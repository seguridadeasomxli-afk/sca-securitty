import { expect, test } from "@playwright/test";
import { login, sql } from "./helpers";

/** SEC-023: gafete con QR firmado; reemitir anula el anterior. */
test("el administrador imprime el gafete firmado y lo reemite", async ({ page }) => {
  const [emp] = await sql<{ id: string; badgeVersion: number }>(
    `SELECT e.id, e."badgeVersion" FROM employees e JOIN sites s ON s.id = e."siteId" WHERE s.code = 'TIJ' AND e.status = 'ACTIVE' AND e."deletedAt" IS NULL ORDER BY e."employeeNumber" LIMIT 1`,
  );
  await login(page, "superadmin");
  await page.goto(`/catalogos/empleados/${emp!.id}`);
  await page.getByRole("link", { name: "Gafete firmado" }).click();
  await page.waitForURL(new RegExp(`/gafetes/${emp!.id}`));
  await expect(page.getByTestId("badge-qr")).toBeVisible();
  await expect(page.getByText(`Versión ${emp!.badgeVersion}`)).toBeVisible();

  await page.getByRole("button", { name: /Reemitir gafete/ }).click();
  await expect(page.getByText("Gafete reemitido")).toBeVisible();
  await expect(page.getByText(`Versión ${emp!.badgeVersion + 1}`)).toBeVisible();
  const [audit] = await sql<{ n: string }>(`SELECT count(*) AS n FROM audit_logs WHERE action = 'BADGE_REISSUE' AND "entityId" = $1`, [emp!.id]);
  expect(Number(audit!.n)).toBeGreaterThan(0);
});
