import { expect, test } from "@playwright/test";
import { login, setModule, sql } from "./helpers";

/**
 * Configuración de módulos en la caseta (docs/CONFIGURACION_MODULOS.md): lo desactivado
 * desaparece de la pantalla en vivo (SSE, < 2 s más la recarga), la ruta directa muestra el aviso
 * y al reactivar vuelve. Ejemplo del diseño: caseta sin acceso peatonal.
 */
test.describe("configuración de módulos en la caseta", () => {
  let cp: { id: string; siteId: string };

  test.beforeAll(async () => {
    const rows = await sql<{ id: string; siteId: string }>(
      `SELECT c.id, c."siteId" FROM user_checkpoints uc JOIN users u ON u.id = uc."userId" JOIN checkpoints c ON c.id = uc."checkpointId" WHERE u.username = 'guardia.mxl1' ORDER BY c.code LIMIT 1`,
    );
    cp = rows[0]!;
  });

  test.afterAll(async () => {
    for (const moduleKey of ["pedestrian", "badges"]) await setModule({ moduleKey, level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: null, reason: "Limpieza E2E" });
  });

  test("peatonal desactivado: el botón desaparece en vivo, la ruta directa avisa y al reactivar vuelve", async ({ page }) => {
    await login(page, "guardia.mxl1");
    await page.goto("/caseta");
    await expect(page.getByTestId("tile-pedestrian")).toBeVisible();
    await expect(page.getByTestId("config-live")).toHaveAttribute("data-live", "1");

    await setModule({ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: "INACTIVE", reason: "Caseta solo de carga (E2E)" });
    // Sin recargar: el aviso CONFIG del canal en vivo repinta la pantalla
    await expect(page.getByTestId("tile-pedestrian")).toHaveCount(0, { timeout: 5_000 });
    await expect(page.getByTestId("tile-exit")).toBeVisible(); // las salidas de lo que ya está dentro siguen
    await expect(page.getByTestId("config-live")).not.toHaveAttribute("data-keys", /pedestrian\.entry\.employee/);

    await page.goto("/caseta/entrada/externo?tipo=VISITOR");
    await expect(page.getByTestId("module-off")).toBeVisible();
    await expect(page.locator("text=Caseta solo de carga (E2E)")).toBeVisible();

    // Copia local para operar sin conexión: no incluye la entrada peatonal
    const cached = await page.evaluate(
      (id) =>
        new Promise<string[] | null>((resolve) => {
          const req = indexedDB.open("sca-config", 1);
          req.onupgradeneeded = () => req.result.createObjectStore("checkpoints", { keyPath: "checkpointId" });
          req.onsuccess = () => {
            const g = req.result.transaction("checkpoints").objectStore("checkpoints").get(id);
            g.onsuccess = () => resolve((g.result as { keys: string[] } | undefined)?.keys ?? null);
          };
        }),
      cp.id,
    );
    expect(cached).not.toBeNull();
    expect(cached).not.toContain("pedestrian.entry.visitor");

    await page.goto("/caseta");
    await expect(page.getByTestId("config-live")).toHaveAttribute("data-live", "1");
    await setModule({ moduleKey: "pedestrian", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: null, reason: "Reactivar (E2E)" });
    await expect(page.getByTestId("tile-pedestrian")).toBeVisible({ timeout: 5_000 });
  });

  test("gafetes desactivados: la entrada de visitante no pide gafete", async ({ page }) => {
    await setModule({ moduleKey: "badges", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: "INACTIVE", reason: "Sin gafetes (E2E)" });
    await login(page, "guardia.mxl1");
    await page.goto("/caseta/entrada/externo?tipo=VISITOR");
    await expect(page.locator("text=Identificación").first()).toBeVisible();
    await expect(page.locator("select[aria-label=Gafete]")).toHaveCount(0);
    await setModule({ moduleKey: "badges", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: null, reason: "Reactivar (E2E)" });
    await page.reload();
    await expect(page.locator("select[aria-label=Gafete]")).toBeVisible();
  });
});
