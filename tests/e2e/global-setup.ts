import Redis from "ioredis";

/**
 * Corridas repetidas en la misma hora agotan las cuotas por usuario (SEC-027) y los límites de
 * recuperación (SEC-011), que viven en Redis. Se limpian solo esos contadores antes de la suite.
 */
export default async function globalSetup() {
  if (!process.env.REDIS_URL) return;
  const r = new Redis(process.env.REDIS_URL);
  try {
    for (const pattern of ["rl:quota:*", "once:quota-alert:*", "fail:pwreset:*"]) {
      let cursor = "0";
      do {
        const [next, keys] = await r.scan(cursor, "MATCH", pattern, "COUNT", 500);
        if (keys.length) await r.del(...keys);
        cursor = next;
      } while (cursor !== "0");
    }
  } finally {
    r.disconnect();
  }
}
