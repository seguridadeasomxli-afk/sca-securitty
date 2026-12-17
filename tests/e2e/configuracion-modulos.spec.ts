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

/** Pantalla de administración (C4): matriz de tres estados, impacto, motivo, historial y reversión. */
test.describe("administración de módulos", () => {
  let cp: { id: string; siteId: string };

  test.beforeAll(async () => {
    const rows = await sql<{ id: string; siteId: string }>(`SELECT c.id, c."siteId" FROM checkpoints c JOIN sites s ON s.id = c."siteId" WHERE s.code = 'ENS' ORDER BY c.code LIMIT 1`);
    cp = rows[0]!;
    await setModule({ moduleKey: "utility", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: null, reason: "Preparación E2E" });
  });

  test.afterAll(async () => {
    await setModule({ moduleKey: "utility", level: "CHECKPOINT", targetId: cp.id, siteId: cp.siteId, state: null, reason: "Limpieza E2E" });
  });

  test("seguridad desactiva utilitarios en una caseta con motivo, lo ve en el historial y lo revierte", async ({ page }) => {
    await login(page, "seguridad");
    await page.goto(`/admin/modulos?objetivo=CHECKPOINT:${cp.id}`);
    await expect(page.getByTestId("module-matrix")).toBeVisible();
    // Seguridad no ve niveles de organización
    await expect(page.locator('select[name=objetivo] option[value^="ORGANIZATION:"]')).toHaveCount(0);
    await page.getByRole("radiogroup", { name: "Estado de Vehículos utilitarios" }).getByRole("radio", { name: "Inactivo" }).click();
    await page.getByRole("button", { name: "Vista previa e impacto" }).click();
    await expect(page.getByTestId("impact")).toBeVisible();
    await page.getByLabel("Motivo del cambio (obligatorio)").fill("Caseta sin utilitarios (E2E)");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.locator("text=Configuración guardada")).toBeVisible();
    const [row] = await sql<{ state: string }>(`SELECT state FROM module_settings WHERE "moduleKey" = 'utility' AND level = 'CHECKPOINT' AND "targetId" = $1`, [cp.id]);
    expect(row?.state).toBe("INACTIVE");

    await page.goto("/admin/modulos/historial?modulo=utility");
    const first = page.getByTestId("config-history").locator("tbody tr").first();
    await expect(first).toContainText("Caseta sin utilitarios (E2E)");
    await first.getByTestId("revert").click();
    await first.getByLabel("Motivo de la reversión").fill("Reversión de prueba (E2E)");
    await first.getByRole("button", { name: "Confirmar" }).click();
    await expect(page.locator("text=Cambio revertido.")).toBeVisible();
    const after = await sql(`SELECT 1 FROM module_settings WHERE "moduleKey" = 'utility' AND level = 'CHECKPOINT' AND "targetId" = $1`, [cp.id]);
    expect(after).toHaveLength(0);
  });

  test("el auditor consulta la matriz sin poder cambiarla", async ({ page }) => {
    await login(page, "auditor");
    await page.goto("/admin/modulos");
    await expect(page.getByTestId("module-matrix")).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
    await expect(page.getByRole("radio").first()).toBeDisabled();
  });
});
