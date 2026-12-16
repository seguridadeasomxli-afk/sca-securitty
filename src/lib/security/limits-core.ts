/**
 * Partes puras de los límites (SEC-027): se usan en el proxy y en pruebas unitarias.
 */
export class QuotaError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super(`Demasiadas solicitudes seguidas. Espera ${Math.max(1, retryAfterSeconds)} s e intenta de nuevo.`);
  }
}

const KB = 1024;
const MB = 1024 * KB;

/** Tamaño máximo del cuerpo por tipo de petición. */
export const BODY_LIMITS = {
  /** Server Actions: una entrada de carga lleva hasta 17 fotos de inspección + sellos. */
  serverAction: 10 * MB,
  /** Un registro de la cola sin conexión (con sus fotos). */
  sync: 2 * MB + 512 * KB,
  /** Resto de las API (JSON pequeños: retos, latidos, opciones de passkey). */
  api: 64 * KB,
  /** Formularios del login y demás POST sin acción. */
  other: 1 * MB,
} as const;

export function bodyLimitFor(pathname: string, isServerAction: boolean): number {
  if (isServerAction) return BODY_LIMITS.serverAction;
  if (pathname === "/api/caseta/sync") return BODY_LIMITS.sync;
  if (pathname.startsWith("/api/")) return BODY_LIMITS.api;
  return BODY_LIMITS.other;
}
