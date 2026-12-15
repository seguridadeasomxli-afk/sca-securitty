import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("criterio: el dashboard filtra por sitio, caseta y fechas, y exporta a Excel y PDF", async ({ page }) => {
  await login(page, "seguridad");
  await page.goto("/analitica");
  const kpi = () => page.locator("[data-testid=kpi]").first().innerText();
  const k0 = await kpi();
  await expect(page.locator("canvas").first()).toBeVisible();

  await page.selectOption("[data-testid=filters] select[name=sitio]", { label: "Mexicali" });
  await page.click("[data-testid=filters] button:has-text('Aplicar')");
  await page.waitForURL(/sitio=/);
  const k1 = await kpi();
  expect(k1).not.toBe(k0);

  const cp = await page.$$eval("[data-testid=filters] select[name=caseta] option", (os) => os.map((o) => o.textContent ?? "").find((t) => t.startsWith("Mexicali"))!);
  await page.selectOption("[data-testid=filters] select[name=caseta]", { label: cp });
  await page.click("[data-testid=filters] button:has-text('Aplicar')");
  await page.waitForURL(/caseta=/);
  const k2 = await kpi();
  expect(k2).not.toBe(k1);

  const hasta = await page.inputValue("input[name=hasta]");
  const d = new Date(`${hasta}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  const desde = d.toISOString().slice(0, 10);
  await page.fill("input[name=desde]", desde);
  await page.click("[data-testid=filters] button:has-text('Aplicar')");
  await page.waitForURL(new RegExp(`desde=${desde}`));
  expect(await kpi()).not.toBe(k2);

  for (const [id, ext, magic] of [
    ["export-xlsx", ".xlsx", "PK"],
    ["export-pdf", ".pdf", "%PDF"],
  ] as const) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`[data-testid=${id}]`)]);
    expect(dl.suggestedFilename()).toContain(desde);
    expect(dl.suggestedFilename().endsWith(ext)).toBe(true);
    expect(readFileSync((await dl.path())!).subarray(0, magic.length).toString()).toBe(magic);
  }

  // Drill-down → listado → detalle con evidencias
  await page.locator("a[data-testid=kpi]").first().click();
  await expect(page.locator("[data-testid=detail-table]")).toBeVisible();
  expect(page.url()).toContain(`desde=${desde}`);
  await page.locator("[data-testid=detail-table] tbody tr").first().locator("a").first().click();
  await page.waitForURL(/\/registros\//);
});

test("un guardia no ve analítica ni puede exportar", async ({ page }) => {
  await login(page, "guardia.mxl1");
  expect((await page.request.get("/api/analitica/exportar?formato=xlsx")).status()).toBe(403);
  await page.goto("/analitica");
  await expect(page).toHaveURL(/sin-acceso/);
});
