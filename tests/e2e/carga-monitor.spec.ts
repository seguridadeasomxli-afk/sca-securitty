import { expect, test, type Page } from "@playwright/test";
import { choose, login, photo, rnd } from "./helpers";

async function cargoHeader(page: Page, eco: string, movement: string, loaded: string) {
  await page.goto("/caseta/carga/entrada");
  await page.fill("#license", "LFE" + rnd(8));
  await page.fill("#licenseExpires", "2028-06-30");
  await page.fill("#driverName", "Chofer Ficticio E2E");
  await photo(page, "Foto del chofer");
  const carrier = page.getByPlaceholder("Busca la transportista");
  await carrier.click();
  await carrier.fill("Trans");
  await page.locator("li[role=option]").first().click();
  await page.fill("#tractorPlate", "T" + rnd(6));
  await page.fill("#tractorEconomic", eco);
  await choose(page, "Con remolque / contenedor");
  await page.fill("#trailerEconomic", "CJ-" + rnd(4));
  await page.fill("#trailerPlate", "R" + rnd(6));
  await choose(page, movement);
  await choose(page, "Exportación");
  await page.fill("#shipment", "SHP-E2E-" + rnd(5));
  await page.locator("#shipment").blur();
  await choose(page, loaded);
}

test("criterios: tracto con 2 sellos e inspección en el monitor < 2 s; sello distinto bloquea y el supervisor libera", async ({ browser }) => {
  const sup = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["camera"] })).newPage();
  await login(sup, "supervisor.mxl");
  await sup.goto("/monitor");
  await expect(sup.locator("[data-testid=monitor-conn]")).toContainText("En vivo", { timeout: 30_000 });
  const tractors = async () => Number(await sup.locator("[data-testid=monitor-tractors] p.text-3xl").innerText());
  const before = await tractors();

  await login(page, "guardia.mxl7");
  const eco = "E2E-" + rnd(3);
  await cargoHeader(page, eco, "Descarga", "Cargada");
  const seals = ["S" + rnd(7), "S" + rnd(7)];
  if (!(await page.getByLabel("Número del sello 1").count())) await page.locator("button", { hasText: "Agregar sello" }).click();
  await page.getByLabel("Número del sello 1").fill(seals[0]!);
  await photo(page, "Foto del sello 1");
  await page.locator("button", { hasText: "Agregar sello" }).click();
  await page.getByLabel("Número del sello 2").fill(seals[1]!);
  await photo(page, "Foto del sello 2");
  await page.locator("button", { hasText: "Marcar pendientes como «Bien»" }).click();
  const t0 = Date.now();
  await page.locator("button", { hasText: "Registrar entrada de la unidad" }).click();
  await sup.waitForFunction((w) => Number(document.querySelector("[data-testid=monitor-tractors] p.text-3xl")?.textContent) === w, before + 1, { timeout: 10_000 });
  expect(Date.now() - t0).toBeLessThan(2_000);

  // Segunda unidad: carga en andén, sale con un sello distinto
  const eco2 = "E2E-" + rnd(3);
  await cargoHeader(page, eco2, "Carga", "Vacía");
  await page.locator("button", { hasText: "Marcar pendientes como «Bien»" }).click();
  await page.locator("button", { hasText: "Registrar entrada de la unidad" }).click();
  await page.locator("a", { hasText: "Ver unidad / andén" }).click();
  await page.waitForURL((u) => /caseta\/carga\/c[a-z0-9]{20,}$/.test(u.pathname));
  const unitUrl = page.url();
  // Los datos demo dependen de la fecha: se busca un andén libre en lugar de suponer el primero
  for (let i = 1; i <= 10; i++) {
    await page.selectOption("#dock", { index: i });
    await page.locator("button", { hasText: "Asignar andén" }).click();
    const outcome = page.locator("[role=status], [role=alert]", { hasText: /andén/i }).first();
    await outcome.waitFor();
    if (!/ocupado/i.test(await outcome.innerText())) break;
  }
  await page.locator("button", { hasText: "Registrar llegada a andén" }).click();
  const d = ["S" + rnd(7), "S" + rnd(7)];
  await page.getByLabel("Número del sello 1").fill(d[0]!);
  await photo(page, "Foto del sello 1");
  await page.locator("button", { hasText: "Agregar sello" }).click();
  await page.getByLabel("Número del sello 2").fill(d[1]!);
  await photo(page, "Foto del sello 2");
  await page.locator("button", { hasText: "Liberar de andén" }).click();
  await expect(page.locator("text=liberada de andén con 2 sello")).toBeVisible();

  const exitWith = async (numbers: string[]) => {
    await page.goto(`${unitUrl}/salida`);
    for (const [i, n] of numbers.entries()) {
      if (i > 0) await page.locator("button", { hasText: "Agregar sello" }).click();
      await page.getByLabel(`Número del sello ${i + 1}`).fill(n);
      await photo(page, `Foto del sello ${i + 1}`);
    }
    const mark = page.locator("button", { hasText: "Marcar pendientes como «Bien»" });
    if (await mark.count()) await mark.click();
    await page.locator("button", { hasText: "Registrar salida" }).last().click();
  };
  await exitWith([d[0]!, "X" + rnd(7)]);
  await expect(page.locator("text=SALIDA BLOQUEADA").first()).toBeVisible();

  await sup.goto("/alertas");
  await sup.locator("a", { hasText: eco2 }).first().click();
  await sup.fill("#release", "Sello cambiado por inspección aduanal; verificado con fotografía y oficio.");
  await sup.locator("button", { hasText: "Liberar salida" }).click();
  await expect(sup.locator("[role=status]")).toBeVisible();

  await page.goto(`${unitUrl}/salida`);
  await expect(page.locator("text=Salida liberada a distancia por supervisor")).toBeVisible();
  await page.getByLabel("Número del sello 1").fill(d[0]!);
  await photo(page, "Foto del sello 1");
  const mark = page.locator("button", { hasText: "Marcar pendientes como «Bien»" });
  if (await mark.count()) await mark.click();
  await page.locator("button", { hasText: "Registrar salida" }).last().click();
  await expect(page.locator("text=Volver a caseta")).toBeVisible();
});
