import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { Secret, TOTP } from "otpauth";
import { DEMO_TOTP_SECRET } from "../../prisma/seed/demo-credentials";
import { decryptField, isEncrypted } from "../../src/lib/security/field-crypto";

export const PASSWORD = "Demo2026!";
export const rnd = (n: number) => Math.random().toString(36).slice(2, 2 + n).toUpperCase().padEnd(n, "X");

/** true si este navegador ya guarda una tableta registrada (IndexedDB «sca-device»). */
async function hasTablet(page: Page): Promise<boolean> {
  return page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open("sca-device", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onsuccess = () => {
          const g = req.result.transaction("kv").objectStore("kv").get("device");
          g.onsuccess = () => {
            req.result.close();
            resolve(!!g.result);
          };
          g.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      }),
  );
}

/**
 * Los oficiales solo entran desde una tableta registrada (SEC-005, D-S01): el supervisor de
 * su sitio registra este navegador como tableta de la caseta del oficial y cierra sesión.
 */
export async function enrollTablet(page: Page, guard: string) {
  const [g] = await sql<{ checkpointId: string; code: string }>(
    `SELECT uc."checkpointId", s.code FROM users u JOIN user_checkpoints uc ON uc."userId" = u.id JOIN checkpoints c ON c.id = uc."checkpointId" JOIN sites s ON s.id = c."siteId" WHERE u.username = $1 LIMIT 1`,
    [guard],
  );
  await login(page, `supervisor.${g!.code.toLowerCase()}`);
  await page.goto("/admin/dispositivos");
  await page.selectOption("#device-checkpoint", g!.checkpointId);
  await page.fill("#device-name", `Tableta E2E ${rnd(4)}`);
  await page.getByRole("button", { name: "Registrar esta tableta" }).click();
  await expect(page.getByTestId("this-device")).toBeVisible();
  await logout(page);
}

export async function login(page: Page, user: string) {
  if (user.startsWith("guardia.")) {
    await page.goto("/login");
    if (!(await hasTablet(page))) await enrollTablet(page, user);
  }
  await page.goto("/login");
  await page.fill("#username", user);
  await page.fill("#password", PASSWORD);
  await page.click("main button[type=submit]");
  // Roles con MFA obligatorio (SEC-007): segundo paso con el TOTP de demo
  const mfa = page.getByTestId("mfa-step");
  await Promise.race([page.waitForURL((u) => !u.pathname.startsWith("/login")), mfa.waitFor()]);
  if (await mfa.isVisible()) {
    await sql(`UPDATE users SET "totpLastStep" = NULL WHERE username = $1`, [user]);
    await page.fill("#totp", demoTotp());
    await page.click("main button[type=submit]");
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  }
  await page.waitForLoadState("networkidle");
  if (await page.locator("text=Elige la caseta").count()) {
    await page.locator("main button").first().click();
    await page.waitForLoadState("networkidle");
  }
}

export async function logout(page: Page) {
  await page.click("header form button[type=submit]");
  await page.waitForURL(/login/);
}

/** Foto con la cámara simulada de Chromium. */
export async function photo(page: Page, label: string) {
  const sec = page.locator("div.space-y-2", { has: page.locator(`p:text-is("${label}")`) }).first();
  await sec.locator("button", { hasText: "Tomar foto" }).click();
  await page.waitForTimeout(1000);
  await sec.locator("button", { hasText: "Capturar" }).click();
  await expect(sec.locator("img")).toBeVisible();
}

export async function sign(page: Page) {
  const box = (await page.locator("canvas[aria-label='Área de firma']").boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + 100);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) await page.mouse.move(box.x + 40 + i * 25, box.y + 60 + (i % 2) * 50, { steps: 3 });
  await page.mouse.up();
}

export async function pickHost(page: Page, query: string) {
  const input = page.getByPlaceholder("Busca al empleado anfitrión");
  await input.click();
  await input.fill(query);
  await page.locator("li[role=option]").first().click();
}

export const choose = (page: Page, name: string) => page.locator(`main button:text-is("${name}")`).first().click();

/** Consulta directa a la BD de demo (DATABASE_URL) para verificar efectos. */
export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const url = (process.env.DATABASE_URL ?? "postgresql://sca:sca@localhost:5432/sca").replace(/\?schema=\w+$/, "");
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.end();
  }
}

/** Visitante completo (cámara, firma, gafete). Devuelve el nombre registrado. */
export async function visitorEntry(page: Page, opts: { fullName?: string; idNumber?: string } = {}) {
  const fullName = opts.fullName ?? `Visitante E2E ${rnd(5)}`;
  await page.goto("/caseta/entrada/externo?tipo=VISITOR");
  await page.fill("#idNumber", opts.idNumber ?? `E2E${Date.now()}`);
  await page.fill("#fullName", fullName);
  await page.locator("#fullName").blur();
  await page.getByPlaceholder("Busca la empresa o escribe el nombre").fill("Consultores Demo SC");
  await pickHost(page, "Brenda");
  await page.selectOption("#reason", { index: 1 });
  await page.selectOption("select[aria-label=Gafete]", { index: 1 });
  await photo(page, "Foto de la persona");
  await photo(page, "Foto de la identificación");
  await page.check("input[type=checkbox]");
  await sign(page);
  await page.locator("main button[type=submit]", { hasText: "Registrar entrada" }).click();
  return fullName;
}

/** Código vigente del secreto TOTP de demo. */
export function demoTotp(): string {
  return new TOTP({ issuer: "SCA Control de Accesos", secret: Secret.fromBase32(DEMO_TOTP_SECRET) }).generate();
}

/** Campo cifrado leído por SQL (SEC-013) → texto plano, para escribirlo en un formulario. */
export function plain(field: string, value: string): string {
  return isEncrypted(value) ? decryptField(field, value) : value;
}

/**
 * Cambia la configuración de un módulo como lo hace el servidor (fila, historial, versión y aviso
 * CONFIG por el canal en vivo), sin pasar por la interfaz de administración. state null = Heredado.
 */
export async function setModule(m: { moduleKey: string; level: "ORGANIZATION" | "SITE" | "CHECKPOINT" | "ROLE" | "USER"; targetId: string; siteId: string | null; state: "ACTIVE" | "INACTIVE" | null; reason?: string }) {
  const reason = m.reason ?? "Prueba E2E";
  const url = (process.env.DATABASE_URL ?? "postgresql://sca:sca@localhost:5432/sca").replace(/\?schema=\w+$/, "");
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("BEGIN");
    const entityId = `${m.moduleKey}|${m.level}|${m.targetId}`;
    let after: Record<string, unknown> | null = null;
    if (m.state === null) {
      await c.query(`DELETE FROM module_settings WHERE "moduleKey" = $1 AND level = $2 AND "targetId" = $3`, [m.moduleKey, m.level, m.targetId]);
    } else {
      const rows = await c.query<{ updatedAt: Date }>(
        `INSERT INTO module_settings (id, "moduleKey", level, "targetId", "siteId", state, reason, "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp())
         ON CONFLICT ("moduleKey", level, "targetId") DO UPDATE SET state = EXCLUDED.state, reason = EXCLUDED.reason, "updatedAt" = clock_timestamp()
         RETURNING "updatedAt"`,
        [`e2e_${rnd(10)}`, m.moduleKey, m.level, m.targetId, m.siteId, m.state, reason],
      );
      after = { moduleKey: m.moduleKey, level: m.level, targetId: m.targetId, state: m.state, validFrom: null, validUntil: null, schedule: null, allowCloseOpen: true, since: rows.rows[0]!.updatedAt.toISOString(), reason };
    }
    await c.query(`INSERT INTO config_changes (id, "entityType", "entityId", action, after, reason, "siteId") VALUES ($1, 'ModuleSetting', $2, $3, $4, $5, $6)`, [
      `e2e_${rnd(10)}`,
      entityId,
      m.state === null ? "CLEAR" : "SET",
      after ? JSON.stringify(after) : null,
      reason,
      m.siteId,
    ]);
    const v = await c.query<{ version: number }>(`UPDATE config_versions SET version = version + 1, "updatedAt" = clock_timestamp() WHERE id = 1 RETURNING version`);
    await c.query(`SELECT pg_notify('sca_events', $1)`, [JSON.stringify({ a: "CONFIG", t: "ModuleSetting", i: String(v.rows[0]!.version), s: m.siteId ?? undefined })]);
    await dropVersionKey();
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    await c.end();
  }
  await dropVersionKey();
}

/** La marca de versión de configuración en Redis se relee de la BD. */
async function dropVersionKey() {
  if (!process.env.REDIS_URL) return;
  const { default: Redis } = await import("ioredis");
  const r = new Redis(process.env.REDIS_URL);
  try {
    await r.del("sca:cfg:version");
  } finally {
    r.disconnect();
  }
}
