import "server-only";
import Redis from "ioredis";
import { dispatchAlerts, runAlertSweeps } from "./sweeps";

/**
 * Tareas periódicas dentro del servidor (D-035): despacho de avisos cada 10 s y revisión
 * de alertas automáticas cada minuto. Con varias instancias, un candado en Redis evita
 * que se ejecuten dos veces; las alertas además son idempotentes.
 */
const g = globalThis as unknown as { __scaScheduler?: { timers: NodeJS.Timeout[] } };

let redis: Redis | null | undefined;
function lockClient(): Redis | null {
  if (redis !== undefined) return redis;
  if (!process.env.REDIS_URL) return (redis = null);
  redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  redis.on("error", () => undefined);
  return redis;
}

async function withLock(name: string, ttlMs: number, fn: () => Promise<unknown>) {
  const r = lockClient();
  if (r && r.status === "ready") {
    const ok = await r.set(`sca:lock:${name}`, String(process.pid), "PX", ttlMs, "NX").catch(() => "OK");
    if (ok !== "OK") return;
  }
  try {
    await fn();
  } catch (err) {
    console.error(`[tareas] ${name} falló:`, err instanceof Error ? err.message : err);
  }
}

export function startScheduler() {
  if (g.__scaScheduler) return;
  const timers = [
    setInterval(() => void withLock("dispatch", 9_000, () => dispatchAlerts()), 10_000),
    setInterval(
      () =>
        void withLock("sweeps", 55_000, async () => {
          const r = await runAlertSweeps();
          const total = Object.values(r).reduce((a, b) => a + b, 0);
          if (total) console.info("[tareas] alertas automáticas:", JSON.stringify(r));
        }),
      60_000,
    ),
  ];
  timers.forEach((t) => t.unref());
  g.__scaScheduler = { timers };
  console.info("[tareas] programador de alertas iniciado");
}
