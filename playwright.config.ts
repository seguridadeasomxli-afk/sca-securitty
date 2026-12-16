import { defineConfig } from "@playwright/test";

// DATABASE_URL para verificar efectos en la BD (Node ≥ 20.12)
try {
  process.loadEnvFile(".env");
} catch {
  /* sin .env: se usan las variables del entorno */
}

/**
 * Pruebas E2E de los flujos de caseta y de los criterios de aceptación.
 * Requieren la BD con el seed de demo (`npm run db:seed`) y, para la prueba sin conexión,
 * el build de producción (`npm run build`): el service worker solo se registra en producción.
 * Por omisión levanta `npm run start`; con E2E_BASE_URL usa un servidor ya en marcha.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1, // comparten la BD de demo
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL,
    trace: "off",
    locale: "es-MX",
    permissions: ["camera"],
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  },
  webServer: process.env.E2E_BASE_URL ? undefined : { command: "npm run start", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
