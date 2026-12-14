/**
 * Reglas puras de vehículos ligeros, utilitarios y transporte de carga (sin BD),
 * para probarlas de forma aislada.
 */
import { normalizeCode } from "@/lib/access/rules";

export const INSPECTION_POINT_COUNT = 17;
export const MAX_SEALS = 6;
export const MAX_ODOMETER_TRIP_KM = 5000;

/** Placas, económicos, sellos y contenedores: solo letras y números en mayúsculas. */
export const normalizePlate = normalizeCode;

// --- Movimientos de carga ----------------------------------------------------------

export type MovementCode = "LOAD" | "UNLOAD" | "EMPTY" | "TRAILER_SWAP" | "YARD_MOVE";

export interface MovementRules {
  /** Requiere ID de embarque. */
  requiresShipment: boolean;
  /** Pasa por andén (carga o descarga). */
  usesDock: boolean;
  /** Debe entrar con remolque. */
  requiresTrailer: boolean;
}

const MOVEMENT_RULES: Record<MovementCode, MovementRules> = {
  LOAD: { requiresShipment: true, usesDock: true, requiresTrailer: false }, // puede llegar sin caja y enganchar una del patio
  UNLOAD: { requiresShipment: true, usesDock: true, requiresTrailer: true },
  EMPTY: { requiresShipment: false, usesDock: false, requiresTrailer: false },
  TRAILER_SWAP: { requiresShipment: false, usesDock: false, requiresTrailer: false },
  YARD_MOVE: { requiresShipment: false, usesDock: false, requiresTrailer: false },
};

export function movementRules(code: string): MovementRules {
  return MOVEMENT_RULES[code as MovementCode] ?? { requiresShipment: false, usesDock: false, requiresTrailer: false };
}

// --- Sellos -------------------------------------------------------------------------

export interface SealComparison {
  matches: boolean;
  /** Esperados que no aparecen. */
  missing: string[];
  /** Capturados que no se esperaban. */
  unexpected: string[];
}

/** Compara sellos como conjuntos (el orden y el formato no importan: "AB-123" = "ab123"). */
export function compareSeals(expected: string[], actual: string[]): SealComparison {
  const exp = new Map(expected.map((s) => [normalizePlate(s), s] as const).filter(([k]) => k));
  const act = new Map(actual.map((s) => [normalizePlate(s), s] as const).filter(([k]) => k));
  const missing = [...exp.entries()].filter(([k]) => !act.has(k)).map(([, v]) => v);
  const unexpected = [...act.entries()].filter(([k]) => !exp.has(k)).map(([, v]) => v);
  return { matches: missing.length === 0 && unexpected.length === 0, missing, unexpected };
}

/** Números de sello repetidos dentro de una misma captura. */
export function duplicateSeals(numbers: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const n of numbers) {
    const k = normalizePlate(n);
    if (!k) continue;
    if (seen.has(k)) dup.add(n);
    seen.add(k);
  }
  return [...dup];
}

export interface ExpectedSealsInput {
  movement: string;
  /** Sellos colocados al liberar del andén (carga). */
  loadingSeals: string[];
  /** Sellos registrados a la entrada. */
  entrySeals: string[];
  loadedOnEntry: boolean;
  /** El remolque que sale es el mismo con el que entró. */
  sameTrailer: boolean;
  /** Si sale con un remolque enganchado del patio: los sellos con los que quedó (null = vacío o sin registro). */
  hookedTrailerSeals: string[] | null;
}

/**
 * Sellos que deben coincidir a la salida, o `null` si no hay nada que validar.
 * - Remolque enganchado del patio: los sellos con los que quedó en patio.
 * - Mismo remolque: los de carga si se cargó; si no, los de entrada mientras no se haya descargado.
 */
export function expectedExitSeals(i: ExpectedSealsInput): string[] | null {
  if (!i.sameTrailer) return i.hookedTrailerSeals && i.hookedTrailerSeals.length ? i.hookedTrailerSeals : null;
  if (i.loadingSeals.length) return i.loadingSeals;
  if (i.loadedOnEntry && i.movement !== "UNLOAD" && i.entrySeals.length) return i.entrySeals;
  return null;
}

// --- Inspección de 17 puntos -----------------------------------------------------------

export interface InspectionPointInput {
  point: number;
  ok: boolean;
}

/** Aprobada solo si se revisaron los 17 puntos y todos están bien. */
export function inspectionOutcome(items: InspectionPointInput[]): {
  complete: boolean;
  result: "APPROVED" | "REJECTED";
  failed: number[];
} {
  const points = new Set(items.map((i) => i.point));
  const complete =
    items.length === INSPECTION_POINT_COUNT &&
    points.size === INSPECTION_POINT_COUNT &&
    [...points].every((p) => Number.isInteger(p) && p >= 1 && p <= INSPECTION_POINT_COUNT);
  const failed = items.filter((i) => !i.ok).map((i) => i.point).sort((a, b) => a - b);
  return { complete, result: failed.length ? "REJECTED" : "APPROVED", failed };
}

// --- Utilitarios ---------------------------------------------------------------------

/** Valida el kilometraje de regreso; devuelve el error o null. */
export function odometerError(out: number, back: number): string | null {
  if (back < out) return `El kilometraje de regreso (${back}) no puede ser menor que el de salida (${out}).`;
  if (back - out > MAX_ODOMETER_TRIP_KM) return `El recorrido de ${back - out} km parece incorrecto; revisa el odómetro.`;
  return null;
}

export function isTripOverdue(expectedReturnAt: Date | null, now: Date, returnedAt: Date | null = null): boolean {
  if (!expectedReturnAt) return false;
  return (returnedAt ?? now).getTime() > expectedReturnAt.getTime();
}

// --- Permanencia de vehículos ----------------------------------------------------------

export interface VehicleRuleLike {
  siteId: string | null;
  vehicleCategory: string | null;
  warnMinutes: number;
  limitMinutes: number;
}

/** Regla de sobreestancia de un vehículo: sitio + categoría > global + categoría. */
export function pickVehicleRule<T extends VehicleRuleLike>(rules: T[], siteId: string, category: string): T | null {
  const ranked = rules
    .filter((r) => r.vehicleCategory === category && (r.siteId === null || r.siteId === siteId))
    .sort((a, b) => (b.siteId ? 1 : 0) - (a.siteId ? 1 : 0));
  return ranked[0] ?? null;
}

// --- Contenedores -----------------------------------------------------------------------

/** Número de contenedor ISO 6346 (4 letras + 7 dígitos) con dígito verificador válido. */
export function isValidContainerNumber(raw: string): boolean {
  const v = normalizePlate(raw);
  if (!/^[A-Z]{4}\d{7}$/.test(v)) return false;
  const value = (ch: string) => {
    if (/\d/.test(ch)) return Number(ch);
    // A=10 … Z=38 omitiendo múltiplos de 11
    let n = 10;
    for (let c = 65; c < ch.charCodeAt(0); c++) {
      n++;
      if (n % 11 === 0) n++;
    }
    return n;
  };
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += value(v[i]!) * 2 ** i;
  return (sum % 11) % 10 === Number(v[10]);
}
