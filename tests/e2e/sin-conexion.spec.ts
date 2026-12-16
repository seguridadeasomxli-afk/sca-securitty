import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { login, sql } from "./helpers";

/** Caché de páginas del service worker con la versión vigente de public/sw.js. */
const PAGES_CACHE = `sca-pages-${/const VERSION = "([^"]+)"/.exec(readFileSync("public/sw.js", "utf8"))![1]}`;

/** Requiere el build de producción: el service worker no se registra en `next dev`. */
test("criterio: la caseta sigue registrando sin internet y sincroniza sin duplicados", async ({ page, context }) => {
  const [enter] = await sql<{ code: string; id: string }>(
    `SELECT e."badgeCode" AS code, e.id FROM employees e JOIN sites s ON s.id = e."siteId"
     WHERE s.code = 'MXL' AND e.status = 'ACTIVE' AND e."deletedAt" IS NULL
       AND NOT EXISTS (SELECT 1 FROM access_records r WHERE r."employeeId" = e.id AND r.status = 'OPEN') ORDER BY e."employeeNumber" DESC LIMIT 1`,
  );
  const [leave] = await sql<{ code: string; id: string }>(
    `SELECT e."badgeCode" AS code, e.id FROM access_records r JOIN employees e ON e.id = r."employeeId" JOIN sites s ON s.id = r."siteId"
     WHERE s.code = 'MXL' AND r.status = 'OPEN' AND r."cargoAccessId" IS NULL AND r."vehicleAccessId" IS NULL LIMIT 1`,
  );
  await login(page, "guardia.mxl1");
  await page.goto("/caseta");
  const hasSw = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 10_000))]);
    return !!reg;
  });
  test.skip(!hasSw, "Sin service worker (servidor de desarrollo): corre contra `npm run build && npm run start`.");
  await page.reload();
  await expect
    .poll(async () => page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname), PAGES_CACHE), { timeout: 20_000 })
    .toContain("/caseta/entrada/empleado");

  await context.setOffline(true);
  await page.goto("/caseta/entrada/empleado");
  await expect(page.locator("[data-testid=connection]")).toHaveAttribute("data-state", "offline");
  await page.fill("input[aria-label='Gafete o número de empleado']", enter!.code);
  await page.click("button:has-text('Registrar entrada')");
  await expect(page.locator("text=se guardó cifrado en la tableta")).toBeVisible();
  // SEC-022: en IndexedDB no queda el gafete ni el payload en claro (AES-GCM con llave no extraíble)
  const raw = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open("sca-offline", 1);
        req.onsuccess = () => {
          const g = req.result.transaction("queue").objectStore("queue").getAll();
          g.onsuccess = () => resolve(JSON.stringify(g.result));
        };
      }),
  );
  expect(raw).toContain('"data"');
  expect(raw).not.toContain(enter!.code);
  expect(raw).not.toContain("payload");

  await page.goto("/caseta");
  await page.fill("input[aria-label='Búsqueda universal']", leave!.code);
  await page.press("input[aria-label='Búsqueda universal']", "Enter");
  await page.click("[data-testid=offline-employee] button:has-text('Salida')");
  await expect(page.locator("[data-testid=queue-count]")).toContainText("2");
  await page.goto("/caseta/pendientes");
  await expect(page.locator("[data-testid=queue-item]")).toHaveCount(2);
  expect(await sql(`SELECT 1 FROM access_records WHERE "employeeId" = $1 AND status = 'OPEN'`, [enter!.id])).toHaveLength(0);

  await context.setOffline(false);
  await expect(page.locator("[data-testid=connection]")).toHaveAttribute("data-state", "online", { timeout: 40_000 });
  const rows = await sql<{ entrySyncedAt: Date | null }>(`SELECT "entrySyncedAt" FROM access_records WHERE "employeeId" = $1 AND status = 'OPEN'`, [enter!.id]);
  expect(rows).toHaveLength(1);
  expect(rows[0]!.entrySyncedAt).not.toBeNull();
  expect(await sql(`SELECT 1 FROM access_records WHERE "employeeId" = $1 AND "exitSyncedAt" IS NOT NULL AND status = 'CLOSED'`, [leave!.id])).toHaveLength(1);
});
