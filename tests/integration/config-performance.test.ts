/**
 * Rendimiento de la carga de configuración (docs/CONFIGURACION_MODULOS.md §9): resolver todas las
 * acciones de una caseta debe tardar menos de 100 ms con la caché (memoria del proceso → Redis → BD).
 * Imprime la medición (frío / Redis / memoria) que se documenta en el manual.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { sharedRedis } from "@/lib/rate-limit";
import { checkpointTarget, configVersion, effectiveActions, type ConfigTarget } from "@/lib/modules/service";
import { activeCustomFields } from "@/lib/custom-fields/service";
import { loadUser } from "./helpers";
import type { CurrentUser } from "@/lib/auth/session";

let guard: CurrentUser;
let target: ConfigTarget;
const g = globalThis as unknown as { __scaCfg2?: { settings: Map<string, unknown> } };

async function clearMemory() {
  g.__scaCfg2?.settings.clear();
}
async function clearRedis() {
  const r = await sharedRedis();
  if (!r) return;
  const keys = await r.keys("sca:cfg:settings:*");
  if (keys.length) await r.del(...keys);
}
async function time(fn: () => Promise<unknown>): Promise<number> {
  const t = performance.now();
  await fn();
  return performance.now() - t;
}
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0;
const round = (x: number) => Math.round(x * 10) / 10;

beforeAll(async () => {
  guard = await loadUser("guardia.mxl1");
  target = (await checkpointTarget(guard.checkpointIds[0]!))!;
  await configVersion(true);
});

describe("rendimiento de la configuración", () => {
  it("la configuración efectiva de una caseta carga en < 100 ms con caché", async () => {
    const load = () => effectiveActions(guard, target);
    const cold: number[] = [];
    const redis: number[] = [];
    const memory: number[] = [];
    for (let i = 0; i < 10; i++) {
      await clearMemory();
      await clearRedis();
      cold.push(await time(load));
      await clearMemory();
      redis.push(await time(load));
    }
    for (let i = 0; i < 50; i++) memory.push(await time(load));
    const fields: number[] = [];
    for (let i = 0; i < 20; i++) fields.push(await time(() => activeCustomFields("ACCESS_RECORD", { siteId: target.siteId, checkpointId: target.checkpointId }, "SUPPLIER")));
    const settings = await prisma.moduleSetting.count();
    console.info(
      JSON.stringify({ filasDeConfiguracion: settings, p95ms: { sinCache: round(p95(cold)), cacheRedis: round(p95(redis)), cacheMemoria: round(p95(memory)), camposPersonalizados: round(p95(fields)) } }),
    );
    expect(p95(redis)).toBeLessThan(100);
    expect(p95(memory)).toBeLessThan(100);
    expect(p95(fields)).toBeLessThan(100);
  });
});
