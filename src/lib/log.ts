/**
 * Bitácora de servidor estructurada (SEC-016, D-S22): una línea JSON por evento con hora, nivel,
 * evento, ID de correlación (`requestId`) y campos. Todo pasa por `redact()`: claves sensibles
 * se ocultan y en los textos se enmascaran correos, números largos (identificaciones,
 * teléfonos), tokens y data URLs. Nunca registrar objetos de petición completos.
 * `SCA_LOG_FORMAT=pretty` (predeterminado en desarrollo) imprime en una línea legible.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const SENSITIVE_KEY = /pass|secret|token|authorization|cookie|totp|otp|^pin$|signature|dataurl|photo|idnumber|license|phone|^code$|^sid$|^key$|credential|assertion/i;
/** IDs internos (cuid/uuid) y nombres técnicos: se conservan para poder correlacionar. */
const ID_KEY = /^(requestId|userId|siteId|deviceId|recordId|reportId|evidenceId|entityId|alertId|event|route|routeType|method|job|kind|type|context|setting|errorCode)$/;
const MAX_STRING = 2000;
const MAX_DEPTH = 5;
const MAX_ITEMS = 20;

/** Enmascara datos personales y secretos dentro de un texto libre. */
export function maskText(s: string): string {
  let out = s.length > MAX_STRING ? `${s.slice(0, MAX_STRING)}…` : s;
  out = out.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "[data-url]");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[jwt]");
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [token]");
  out = out.replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-])[A-Za-z0-9.-]*\.([A-Za-z]{2,})/g, "$1***@$2***.$3");
  out = out.replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[token]");
  out = out.replace(/\d{6,}/g, (d) => `${"*".repeat(d.length - 4)}${d.slice(-4)}`);
  return out;
}

function errorFields(e: Error, depth: number): LogFields {
  const base: LogFields = { name: e.name, message: maskText(e.message) };
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string") base.errorCode = code;
  if (e.stack) base.stack = maskText(e.stack.split("\n").slice(0, 8).join("\n"));
  if (e.cause && depth < MAX_DEPTH) base.cause = redact(e.cause, depth + 1);
  return base;
}

/** Copia segura para registrar: profundidad, tamaño y contenido acotados. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return maskText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return errorFields(value, depth);
  if (depth >= MAX_DEPTH) return "[…]";
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ITEMS).map((v) => redact(v, depth + 1));
    return value.length > MAX_ITEMS ? [...items, `… ${value.length - MAX_ITEMS} más`] : items;
  }
  if (value instanceof Uint8Array) return `[${value.byteLength} bytes]`;
  if (typeof value === "object") {
    const out: LogFields = {};
    for (const [k, v] of Object.entries(value as LogFields).slice(0, 50)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[oculto]" : ID_KEY.test(k) && typeof v === "string" ? v.slice(0, 100) : redact(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const minLevel = (): number => LEVELS[(process.env.SCA_LOG_LEVEL as LogLevel) ?? "info"] ?? 20;
const pretty = (): boolean => (process.env.SCA_LOG_FORMAT ?? (process.env.NODE_ENV === "development" ? "pretty" : "json")) === "pretty";

/** Línea lista para escribir (exportada para pruebas). */
export function formatLog(level: LogLevel, event: string, fields: LogFields = {}, now = new Date()): string {
  const safe = redact(fields) as LogFields;
  if (pretty()) {
    const rest = Object.entries(safe)
      .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
      .join(" ");
    return `${now.toISOString()} ${level.toUpperCase()} ${event}${rest ? ` ${rest}` : ""}`;
  }
  return JSON.stringify({ ts: now.toISOString(), level, event, ...safe });
}

function write(level: LogLevel, event: string, fields?: LogFields) {
  if (LEVELS[level] < minLevel()) return;
  const line = formatLog(level, event, fields);
  if (level === "error" || level === "warn") process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const log = {
  debug: (event: string, fields?: LogFields) => write("debug", event, fields),
  info: (event: string, fields?: LogFields) => write("info", event, fields),
  warn: (event: string, fields?: LogFields) => write("warn", event, fields),
  error: (event: string, fields?: LogFields) => write("error", event, fields),
};

// --- ID de correlación -----------------------------------------------------------------

export const REQUEST_ID_HEADER = "x-request-id";
const VALID_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Conserva un ID entrante bien formado (p. ej. del balanceador); si no, genera uno. */
export function requestIdFrom(incoming: string | null | undefined): string {
  return incoming && VALID_ID.test(incoming) ? incoming : crypto.randomUUID();
}

/** ID de correlación de la petición actual (Server Actions, route handlers, páginas). */
export async function currentRequestId(): Promise<string | undefined> {
  try {
    const { headers } = await import("next/headers");
    return (await headers()).get(REQUEST_ID_HEADER) ?? undefined;
  } catch {
    return undefined; // fuera de una petición (tareas, colas)
  }
}

/** Referencia corta para mostrar al usuario y buscar en la bitácora. */
export function shortRef(requestId: string | undefined): string {
  return requestId ? requestId.replace(/-/g, "").slice(0, 8) : "";
}
