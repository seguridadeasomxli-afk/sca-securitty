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

test("Embarques llama a andén una unidad del patio pensión y la caseta la ve en vivo", async ({ browser }) => {
  const ship = await (await browser.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
  const guard = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await login(ship, "embarques.mxl");
  // El inicio lleva a Embarques a su monitor
  await expect(ship).toHaveURL(/\/embarques$/);
  await expect(ship.getByTestId("live-conn")).toContainText("En vivo", { timeout: 30_000 });
  await expect(ship.getByTestId("dock-grid")).toBeVisible();
  // Sin datos personales en el monitor de embarques
  const names = await sql<{ driverName: string }>(`SELECT "driverName" FROM pension_stays WHERE "siteId" = 'site_mxl' AND "driverName" IS NOT NULL`);
  for (const n of names) await expect(ship.locator("main")).not.toContainText(n.driverName);

  await login(guard, "guardia.mxl10");
  await guard.goto("/caseta/pension");

  // Unidad sin llamada → «Llamar a andén» a un andén libre
  const candidate = ship.getByTestId("shipping-row").filter({ has: ship.getByTestId("call-dock") }).first();
  const eco = (await candidate.locator("p.text-lg").innerText()).split(" · ")[0]!.trim();
  const row = ship.getByTestId("shipping-row").filter({ hasText: eco }).first();
  await row.getByTestId("call-dock").click();
  const freeDock = await ship.getByTestId("dock-free").first().locator("p.font-bold").innerText();
  await row.locator("select").selectOption({ label: `${freeDock} · Libre` });
  await row.getByRole("button", { name: "Urgente" }).click();
  await row.locator("input[id^=note-]").fill("Cliente esperando");
  await row.getByTestId("send-call").click();
  await expect(ship.getByRole("status")).toContainText(`llamado a ${freeDock}`);

  // La caseta del patio pensión lo ve sin recargar a mano (aviso en vivo o sondeo)
  await expect(guard.getByTestId("pension-list")).toContainText(freeDock, { timeout: 35_000 });
  const [call] = await sql<{ status: string; priority: string }>(
    `SELECT c.status, c.priority FROM dock_calls c JOIN pension_stays s ON s.id = c."pensionStayId" WHERE s."tractorEconomic" = $1 OR s."trailerEconomic" = $1 ORDER BY c."requestedAt" DESC LIMIT 1`,
    [eco.replace(/^Remolque /, "")],
  );
  expect(call).toMatchObject({ status: "PENDING", priority: "URGENT" });
});
