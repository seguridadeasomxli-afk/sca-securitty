/**
 * Política de bloqueo progresivo del inicio de sesión (SEC-010). Lógica pura (probada en
 * unitarias); los contadores viven en Redis (`src/lib/rate-limit.ts`).
 *
 * - Pareja IP+usuario: tras 5 fallos, espera de 30 s que se duplica en cada fallo (máx. 15 min).
 * - Usuario (desde cualquier IP): tras 10 fallos, espera de 1 min duplicándose (máx. 30 min)
 *   y alerta ACCOUNT_LOCKED. El umbral más alto evita que un tercero bloquee a voluntad la
 *   cuenta de un guardia desde una sola IP (DoS en caseta).
 * - IP (cualquier usuario, password spraying): tras 20 fallos, espera de 1 min duplicándose
 *   (máx. 1 h) y alerta BRUTE_FORCE.
 * Los contadores se indexan por el texto de usuario recibido, exista o no la cuenta, para que
 * el comportamiento sea idéntico y no revele cuentas (SEC-009).
 */
export interface ThrottleRule {
  threshold: number;
  baseSeconds: number;
  maxSeconds: number;
  windowSeconds: number;
}

export const LOGIN_RULES = {
  pair: { threshold: 5, baseSeconds: 30, maxSeconds: 15 * 60, windowSeconds: 60 * 60 },
  user: { threshold: 10, baseSeconds: 60, maxSeconds: 30 * 60, windowSeconds: 2 * 60 * 60 },
  ip: { threshold: 20, baseSeconds: 60, maxSeconds: 60 * 60, windowSeconds: 2 * 60 * 60 },
} satisfies Record<string, ThrottleRule>;

/** Segundos de espera exigidos tras `count` fallos (0 si aún no se alcanza el umbral). */
export function backoffSeconds(count: number, rule: ThrottleRule): number {
  if (count < rule.threshold) return 0;
  const exp = Math.min(count - rule.threshold, 20);
  return Math.min(rule.baseSeconds * 2 ** exp, rule.maxSeconds);
}

/** Segundos que faltan para poder reintentar (0 = permitido). */
export function retryAfter(state: { count: number; lastAt: number }, rule: ThrottleRule, now: number): number {
  const wait = backoffSeconds(state.count, rule);
  if (!wait) return 0;
  return Math.max(0, Math.ceil((state.lastAt + wait * 1000 - now) / 1000));
}
