import { sha256, stableStringify } from "./crypto";

/** Lógica pura de la bitácora (sin BD), compartida por app, seed y pruebas. */

export interface AuditInput {
  userId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  deviceId?: string | null;
}

export interface AuditHashFields {
  at: Date;
  userId: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
  prevHash: string | null;
}

const SENSITIVE_KEYS = new Set(["passwordHash", "password", "totpSecret", "currentPassword", "newPassword"]);

/** Normaliza a JSON plano y oculta campos sensibles. */
export function redact(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  const plain = JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  ) as unknown;
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, val]) => [k, SENSITIVE_KEYS.has(k) ? "[REDACTADO]" : walk(val)]),
      );
    }
    return v;
  };
  return walk(plain);
}

export function computeAuditHash(f: AuditHashFields): string {
  return sha256(
    stableStringify({
      at: f.at.toISOString(),
      userId: f.userId,
      action: f.action,
      entityType: f.entityType,
      entityId: f.entityId,
      before: f.before ?? null,
      after: f.after ?? null,
      ip: f.ip,
      userAgent: f.userAgent,
      deviceId: f.deviceId,
      prevHash: f.prevHash,
    }),
  );
}

/** Diferencia superficial: solo los campos que cambiaron. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (stableStringify(before[key]) !== stableStringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}
