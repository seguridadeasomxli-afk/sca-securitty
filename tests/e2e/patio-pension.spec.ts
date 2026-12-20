import { expect, test } from "@playwright/test";
import { choose, login, photo, rnd, sql } from "./helpers";

/** Patio pensión (docs/PATIO_PENSION.md): llegada con sellos desde la caseta propia, inventario y salida sin llamada. */
test("caseta del patio pensión: llegada con sello y foto, inventario, detalle y salida sin llamada", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["camera"] })).newPage();
  await login(page, "guardia.mxl10");
  await page.goto("/caseta");
  // En la caseta 4 solo el patio pensión (y salidas) está encendido
  await expect(page.getByTestId("tile-pension")).toBeVisible();
  await expect(page.getByTestId("tile-cargo")).toHaveCount(0);
  await page.getByTestId("tile-pension").click();
  await expect(page.getByTestId("pension-list")).toBeVisible();

  await page.getByTestId("pension-arrival").click();
  const eco = "PE2E-" + rnd(3);
  const plate = "PT" + rnd(5);
  await page.fill("#license", "LFP" + rnd(8));
  await page.fill("#licenseExpires", "2029-03-31");
  await page.fill("#driverName", "Operador Ficticio Pensión");
  await photo(page, "Foto del operador");
  const carrier = page.getByPlaceholder("Busca la transportista");
  await carrier.click();
  await carrier.fill("Trans");
  await page.locator("li[role=option]").first().click();
  await page.fill("#tractorPlate", plate);
  await page.fill("#tractorEconomic", eco);
  await page.fill("#trailerEconomic", "CJP-" + rnd(4));
  await choose(page, "Carga");
  await choose(page, "Exportación");
  await choose(page, "Cargada");
  const seal = "SP" + rnd(7);
  if (!(await page.getByLabel("Número del sello 1").count())) await page.locator("button", { hasText: "Agregar sello" }).click();
  await page.getByLabel("Número del sello 1").fill(seal);
  await photo(page, "Foto del sello 1");
  await page.locator("button", { hasText: "Registrar llegada al patio pensión" }).click();
  await expect(page.getByRole("status")).toContainText("Llegada a patio pensión registrada");

  const [stay] = await sql<{ id: string; status: string }>(`SELECT id, status FROM pension_stays WHERE "tractorEconomic" = $1`, [eco]);
  expect(stay?.status).toBe("IN_PENSION");
  const seals = await sql<{ number: string }>(`SELECT number FROM pension_seals WHERE "pensionStayId" = $1`, [stay!.id]);
  expect(seals.map((s) => s.number)).toEqual([seal]);

  // Inventario con búsqueda y detalle (la licencia se muestra enmascarada)
  await page.goto(`/caseta/pension?q=${eco}`);
  await page.locator("[data-testid=pension-list] a").first().click();
  await expect(page.locator("h1")).toContainText(eco);
  await expect(page.locator("main")).toContainText(seal);
  await expect(page.locator("main")).not.toContainText(/LFP[A-Z0-9]{8}/);

  // Salida sin llamada
  await page.fill("#leaveReason", "El transportista la retira: cita reprogramada");
  await page.locator("button", { hasText: "Registrar salida del patio pensión" }).click();
  await expect(page.getByRole("status")).toContainText("Salida del patio pensión registrada");
  const [after] = await sql<{ status: string }>(`SELECT status FROM pension_stays WHERE id = $1`, [stay!.id]);
  expect(after?.status).toBe("LEFT");
});
