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

/** Constructor de catálogos (C6): el superadministrador crea un catálogo con un campo y un valor. */
test("constructor de catálogos: catálogo, campo numérico validado y valor", async ({ page }) => {
  const key = `e2e_${Date.now().toString(36).slice(-6)}`;
  await login(page, "superadmin");
  await page.goto("/admin/catalogos-personalizados");
  await page.locator("summary", { hasText: "Nuevo catálogo" }).click();
  await page.getByLabel("Clave del catálogo").fill(key);
  await page.getByLabel("Nombre del catálogo").fill("Rampas E2E");
  await page.getByRole("button", { name: "Guardar catálogo" }).click();
  await expect(page).toHaveURL(new RegExp(`catalogo=${key}`));
  await page.getByLabel("Clave del campo").fill("capacidad");
  await page.getByLabel("Etiqueta del campo").fill("Capacidad (t)");
  await page.getByLabel("Tipo de campo").selectOption("NUMBER");
  await page.getByLabel("Máximo").fill("80");
  await page.getByRole("button", { name: "Agregar campo" }).click();
  await expect(page.locator("text=Campo guardado.")).toBeVisible();
  const form = page.getByTestId("value-form");
  await form.getByLabel("Código del valor").fill("R1");
  await form.getByLabel("Nombre del valor").fill("Rampa 1");
  await form.getByLabel("Capacidad (t)").fill("120");
  await form.getByRole("button", { name: "Guardar valor" }).click();
  await expect(form.locator("text=Máximo 80").or(form.locator("text=máximo 80"))).toBeVisible();
  await form.getByLabel("Capacidad (t)").fill("40");
  await form.getByRole("button", { name: "Guardar valor" }).click();
  await expect(page.getByTestId("values-panel").locator("td", { hasText: "Rampa 1" })).toBeVisible();
  await sql(`UPDATE custom_catalogs SET active = false WHERE key = $1`, [key]);
});

/** Campos personalizados (C7): «Orden de compra» del seed se pide solo a proveedores y se busca en Registros. */
test("campo personalizado: se pide a proveedores, no a visitantes, y se busca en registros", async ({ page }) => {
  await login(page, "guardia.mxl1");
  await page.goto("/caseta/entrada/externo?tipo=SUPPLIER");
  const fields = page.getByTestId("custom-fields");
  await expect(fields.getByLabel("Orden de compra")).toBeVisible();
  await expect(fields.locator("text=Formato OC-123456")).toBeVisible();
  await page.goto("/caseta/entrada/externo?tipo=VISITOR");
  await expect(page.getByTestId("custom-fields")).toHaveCount(0);

  await page.context().clearCookies();
  await login(page, "superadmin");
  await page.goto("/admin/campos-personalizados");
  await expect(page.getByTestId("custom-field-list")).toContainText("Orden de compra");
  await expect(page.getByTestId("custom-field-list")).toContainText("Organización");
  const [row] = await sql<{ oc: string }>(`SELECT "customFields"->>'orden_compra' AS oc FROM access_records WHERE "customFields" ? 'orden_compra' ORDER BY "entryAt" DESC LIMIT 1`);
  await page.goto(`/registros?campo=orden_compra&valor=${row!.oc}`);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("tbody tr a").first().click();
  await expect(page.getByTestId("record-custom-fields")).toContainText(row!.oc);
});
