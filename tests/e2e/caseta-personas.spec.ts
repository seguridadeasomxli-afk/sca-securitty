import { expect, test } from "@playwright/test";
import { login, logout, photo, pickHost, plain, sign, sql, visitorEntry } from "./helpers";

test.describe("caseta de personas", () => {
  test("visitante completo con cámara, firma y gafete; salida con devolución", async ({ page }) => {
    await login(page, "guardia.mxl1");
    const t0 = Date.now();
    const name = await visitorEntry(page);
    await expect(page.locator(`text=Entrada registrada: ${name}`)).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(60_000); // < 60 s (automatizado)

    await page.goto(`/caseta/salida?q=${encodeURIComponent(name)}`);
    await page.locator("a", { hasText: name }).click();
    await expect(page.locator("img[alt='Foto de entrada']")).toBeVisible();
    await page.locator("button", { hasText: "Sí, lo devolvió" }).click();
    await page.locator("button", { hasText: "Registrar salida" }).click();
    await expect(page.locator(`text=Salida registrada: ${name}`)).toBeVisible();
    const [row] = await sql<{ status: string; badge: string }>(
      `SELECT r.status, b.status AS badge FROM access_records r JOIN badges b ON b.id = r."badgeId" WHERE r."fullNameSnapshot" = $1`,
      [name],
    );
    expect(row).toEqual({ status: "CLOSED", badge: "AVAILABLE" });
  });

  test("criterio: lista restringida no ingresa sin supervisor y genera alerta crítica", async ({ page, browser }) => {
    const [blocked] = await sql<{ fullName: string; idNumber: string }>(
      `SELECT "fullName", "idNumber" FROM restricted_entries WHERE "targetType" = 'PERSON' AND level = 'REQUIRES_SUPERVISOR' AND "siteId" IS NULL AND "idNumber" IS NOT NULL AND "deletedAt" IS NULL LIMIT 1`,
    );
    await login(page, "guardia.mxl1");
    await page.goto("/caseta/entrada/externo?tipo=VISITOR");
    await page.fill("#idNumber", plain("idNumber", blocked!.idNumber));
    await page.fill("#fullName", blocked!.fullName);
    await page.locator("#fullName").blur();
    await expect(page.locator("text=Lista restringida").first()).toBeVisible();
    await page.getByPlaceholder("Busca la empresa o escribe el nombre").fill("Sin empresa");
    await pickHost(page, "Brenda");
    await page.selectOption("#reason", { index: 1 });
    await page.selectOption("select[aria-label=Gafete]", { index: 1 });
    await photo(page, "Foto de la persona");
    await photo(page, "Foto de la identificación");
    await page.check("input[type=checkbox]");
    await sign(page);
    await page.locator("main button[type=submit]", { hasText: "Registrar entrada" }).click();
    await expect(page.locator("text=Autorización de supervisor").first()).toBeVisible();
    const open = await sql(`SELECT 1 FROM access_records WHERE "fullNameSnapshot" = $1 AND status = 'OPEN'`, [blocked!.fullName]);
    expect(open).toHaveLength(0);

    const sup = await (await browser.newContext()).newPage();
    await login(sup, "supervisor.mxl");
    await sup.goto("/alertas");
    await expect(sup.locator("a", { hasText: blocked!.fullName }).first()).toBeVisible();
    const alerts = await sql<{ severity: string }>(
      `SELECT severity FROM alerts WHERE type = 'RESTRICTED_MATCH' AND title LIKE $1 AND "createdAt" > now() - interval '5 minutes'`,
      [`%${blocked!.fullName}%`],
    );
    expect(alerts.map((a) => a.severity)).toContain("CRITICAL");
    await logout(sup);
  });
});
