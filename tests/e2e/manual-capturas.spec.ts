import { test } from "@playwright/test";
import { login, sql } from "./helpers";

/**
 * Capturas de docs/MANUAL_CONFIGURACION.md (no es una prueba). Solo corre con CAPTURAS=1:
 *   CAPTURAS=1 npx playwright test tests/e2e/manual-capturas.spec.ts --trace off
 * Requiere la BD con el seed de demo (incluye la configuración de demostración).
 */
test.skip(!process.env.CAPTURAS, "solo para regenerar las capturas del manual");
test.use({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });

const DIR = "docs/img/configuracion";
const shot = (page: import("@playwright/test").Page, name: string) => page.screenshot({ path: `${DIR}/${name}.png`, fullPage: false });

test("capturas de administración", async ({ page }) => {
  const [mxlC3] = await sql<{ id: string }>(`SELECT c.id FROM checkpoints c JOIN sites s ON s.id = c."siteId" WHERE s.code = 'MXL' AND c.code = 'C3'`);
  await login(page, "superadmin");
  await page.goto(`/admin/modulos?objetivo=CHECKPOINT:${mxlC3!.id}`);
  await page.getByTestId("module-matrix").waitFor();
  await shot(page, "01-matriz-modulos");
  await page.goto("/admin/modulos/historial");
  await shot(page, "02-historial");
  await page.goto("/admin/modulos/plantillas");
  await shot(page, "03-plantillas");
  await page.goto("/catalogos/tipos-movimiento/disponibilidad");
  await shot(page, "04-disponibilidad-catalogo");
  await page.goto("/admin/catalogos-personalizados?catalogo=andenes_cliente");
  await shot(page, "05-catalogo-personalizado");
  await page.goto("/admin/campos-personalizados");
  await shot(page, "06-campos-personalizados");
  await page.goto("/admin/configuracion");
  await shot(page, "07-parametros");
});

test("capturas de caseta", async ({ page }) => {
  await login(page, "guardia.mxl1");
  await page.goto("/caseta/entrada/externo?tipo=SUPPLIER");
  await page.getByTestId("custom-fields").scrollIntoViewIfNeeded();
  await shot(page, "08-caseta-campo-personalizado");
  await page.context().clearCookies();
  await login(page, "guardia.mxl7");
  await page.goto("/caseta");
  await shot(page, "09-caseta-sin-peatonal");
});
