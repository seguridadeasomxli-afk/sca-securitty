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
  redis.setMaxListeners(100); // muchas llamadas concurrentes esperan «ready» al arrancar
  redis.on("error", () => {
    /* se usa el respaldo en memoria */
  });
  return redis;
}

/** Cliente listo; espera hasta 500 ms a que termine de conectar (evita alternar memoria/Redis). */
async function readyClient(): Promise<Redis | null> {
  const r = client();
  if (!r) return null;
  if (r.status === "connecting" || r.status === "connect" || r.status === "wait") {
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 500);
      r.once("ready", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
  return r.status === "ready" ? r : null;
}

/** Redis compartido listo para usar, o null (sin REDIS_URL o caído). */
export const sharedRedis = readyClient;

const memory = new Map<string, { count: number; resetAt: number }>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
  const r = await readyClient();
  if (r) {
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
  const r = await readyClient();
  if (r) await r.del(`rl:${key}`).catch(() => undefined);
}

// --- Contadores de fallos con retraso exponencial (SEC-010) -------------------------------

export interface FailureState {
  count: number;
  lastAt: number; // epoch ms del último fallo (0 si no hay)
}

const memoryFailures = new Map<string, FailureState & { expiresAt: number }>();

export async function getFailures(key: string): Promise<FailureState> {
  const r = await readyClient();
  if (r) {
    try {
      const h = await r.hgetall(`fail:${key}`);
      return { count: Number(h.count ?? 0), lastAt: Number(h.lastAt ?? 0) };
    } catch {
      /* respaldo en memoria */
    }
  }
  const e = memoryFailures.get(key);
  if (!e || e.expiresAt <= Date.now()) return { count: 0, lastAt: 0 };
  return { count: e.count, lastAt: e.lastAt };
}

/** Suma un fallo; el contador expira `windowSeconds` después del último fallo. */
export async function recordFailure(key: string, windowSeconds: number, now = Date.now()): Promise<FailureState> {
  const r = await readyClient();
  if (r) {
    try {
      const k = `fail:${key}`;
      const [[, count]] = (await r.multi().hincrby(k, "count", 1).hset(k, "lastAt", now).expire(k, windowSeconds).exec()) as [[unknown, number]];
      return { count: Number(count), lastAt: now };
    } catch {
      /* respaldo en memoria */
    }
  }
  const prev = await getFailures(key);
  const next = { count: prev.count + 1, lastAt: now, expiresAt: now + windowSeconds * 1000 };
  memoryFailures.set(key, next);
  return { count: next.count, lastAt: now };
}

export async function clearFailures(key: string): Promise<void> {
  memoryFailures.delete(key);
  const r = await readyClient();
  if (r) await r.del(`fail:${key}`).catch(() => undefined);
}

const memoryOnce = new Map<string, number>();

/** true la primera vez que se pide `key` dentro de `seconds` (dedupe de eventos repetidos). */
export async function onceWithin(key: string, seconds: number, now = Date.now()): Promise<boolean> {
  const r = await readyClient();
  if (r) {
    const ok = await r.set(`once:${key}`, "1", "EX", seconds, "NX").catch(() => null);
    if (ok !== null || r.status === "ready") return ok === "OK";
  }
  const until = memoryOnce.get(key);
  if (until && until > now) return false;
  memoryOnce.set(key, now + seconds * 1000);
  return true;
}

/** Olvida un `onceWithin` (pruebas y reinicios manuales). */
export async function clearOnce(key: string): Promise<void> {
  memoryOnce.delete(key);
  const r = await readyClient();
  if (r) await r.del(`once:${key}`).catch(() => undefined);
}
