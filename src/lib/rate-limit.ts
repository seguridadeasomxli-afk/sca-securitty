import "server-only";
import Redis from "ioredis";

/**
 * Rate limiting de ventana fija. Usa Redis si está disponible (compartido entre
 * instancias); si no, un mapa en memoria (válido para una sola instancia / dev).
 */
let redis: Redis | null | undefined;
function client(): Redis | null {
  if (redis !== undefined) return redis;
  if (!process.env.REDIS_URL) return (redis = null);
  redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: false, enableOfflineQueue: false });
  redis.on("error", () => {
    /* se usa el respaldo en memoria */
  });
  return redis;
}

const memory = new Map<string, { count: number; resetAt: number }>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  const r = client();
  if (r && r.status === "ready") {
    try {
      const k = `rl:${key}`;
      const count = await r.incr(k);
      if (count === 1) await r.expire(k, windowSeconds);
      const ttl = await r.ttl(k);
      return { allowed: count <= limit, remaining: Math.max(0, limit - count), retryAfterSeconds: Math.max(ttl, 0) };
    } catch {
      /* respaldo en memoria */
    }
  }
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: windowSeconds };
  }
  entry.count += 1;
  return {
    allowed: entry.count <= limit,
    remaining: Math.max(0, limit - entry.count),
    retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
  };
}

/** Reinicia el contador (p. ej., tras una autenticación correcta: solo cuentan los intentos fallidos seguidos). */
export async function rateLimitReset(key: string): Promise<void> {
  memory.delete(key);
  const r = client();
  if (r && r.status === "ready") await r.del(`rl:${key}`).catch(() => undefined);
}
