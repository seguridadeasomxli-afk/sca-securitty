/**
 * Reglas de acceso puras (sin BD) para poder probarlas de forma aislada.
 */

/** Mayúsculas, sin acentos ni espacios repetidos: para comparar nombres. */
export function normalizeName(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9Ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Solo letras y números en mayúsculas: para identificaciones, RFC y placas. */
export function normalizeCode(value: string | null | undefined): string {
  return (value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// --- Lista restringida ---------------------------------------------------------

export type RestrictionLevel = "BLOCK" | "REQUIRES_SUPERVISOR";

export interface RestrictedRow {
  id: string;
  targetType: "PERSON" | "VEHICLE" | "COMPANY";
  siteId: string | null;
  personId: string | null;
  companyId: string | null;
  vehicleId?: string | null;
  fullName: string | null;
  idNumber: string | null;
  plate?: string | null;
  rfc: string | null;
  reason: string;
  level: RestrictionLevel;
  validFrom: Date;
  validUntil: Date | null;
  deletedAt?: Date | null;
}

export interface Candidate {
  siteId: string;
  personId?: string | null;
  fullName?: string | null;
  idNumber?: string | null;
  companyId?: string | null;
  companyRfc?: string | null;
  vehicleId?: string | null;
  plate?: string | null;
}

export interface RestrictedMatch {
  entryId: string;
  level: RestrictionLevel;
  reason: string;
  matchedBy: "persona" | "identificación" | "nombre" | "empresa" | "vehículo" | "placa";
}

export function isRestrictionActive(row: RestrictedRow, siteId: string, now: Date): boolean {
  if (row.deletedAt) return false;
  if (row.siteId && row.siteId !== siteId) return false;
  if (row.validFrom > now) return false;
  if (row.validUntil && row.validUntil <= now) return false;
  return true;
}

/** Coincidencias de una persona, su empresa o un vehículo con la lista restringida vigente. */
export function matchRestricted(rows: RestrictedRow[], c: Candidate, now = new Date()): RestrictedMatch[] {
  const name = normalizeName(c.fullName);
  const idNumber = normalizeCode(c.idNumber);
  const rfc = normalizeCode(c.companyRfc);
  const plate = normalizeCode(c.plate);
  const out: RestrictedMatch[] = [];
  for (const r of rows) {
    if (!isRestrictionActive(r, c.siteId, now)) continue;
    let by: RestrictedMatch["matchedBy"] | null = null;
    if (r.targetType === "PERSON") {
      if (c.personId && r.personId === c.personId) by = "persona";
      else if (idNumber && normalizeCode(r.idNumber) === idNumber) by = "identificación";
      else if (name && normalizeName(r.fullName) === name) by = "nombre";
    } else if (r.targetType === "COMPANY") {
      if ((c.companyId && r.companyId === c.companyId) || (rfc && normalizeCode(r.rfc) === rfc)) by = "empresa";
    } else if (r.targetType === "VEHICLE") {
      if (c.vehicleId && r.vehicleId === c.vehicleId) by = "vehículo";
      else if (plate && normalizeCode(r.plate) === plate) by = "placa";
    }
    if (by) out.push({ entryId: r.id, level: r.level, reason: r.reason, matchedBy: by });
  }
  return out;
}

// --- Decisión de ingreso -------------------------------------------------------

export interface ExpiredItem {
  label: string;
  expiredAt: Date;
}

export interface EntryScreening {
  restricted: RestrictedMatch[];
  expired: ExpiredItem[];
  companySuspended: boolean;
}

export type EntryDecision =
  | { kind: "allow" }
  | { kind: "deny"; reasons: string[] }
  | { kind: "needs_supervisor"; reasons: string[] };

/**
 * - Lista restringida con bloqueo total → se niega (ni el supervisor puede liberar).
 * - Lista restringida "requiere supervisor", documentos vencidos o empresa suspendida
 *   → requiere autorización de supervisor con justificación.
 */
export function decideEntry(s: EntryScreening, supervisorAuthorized: boolean): EntryDecision {
  const blocks = s.restricted.filter((m) => m.level === "BLOCK");
  if (blocks.length) {
    return { kind: "deny", reasons: blocks.map((m) => `Lista restringida (bloqueo total) por ${m.matchedBy}: ${m.reason}`) };
  }
  const reasons = [
    ...s.restricted.map((m) => `Lista restringida (requiere supervisor) por ${m.matchedBy}: ${m.reason}`),
    ...s.expired.map((e) => `${e.label} vencido`),
    ...(s.companySuspended ? ["Empresa suspendida"] : []),
  ];
  if (reasons.length && !supervisorAuthorized) return { kind: "needs_supervisor", reasons };
  return { kind: "allow" };
}

// --- Horario y permanencia -----------------------------------------------------

/** ¿La hora local "HH:MM" cae fuera del horario permitido? Soporta horarios que cruzan medianoche. */
export function isOutsideHours(localHHMM: string, hours: { start: string; end: string } | null | undefined): boolean {
  if (!hours) return false;
  const { start, end } = hours;
  if (start === end) return false;
  return start < end ? localHHMM < start || localHHMM >= end : localHHMM < start && localHHMM >= end;
}

export interface OverstayRuleLike {
  siteId: string | null;
  personType: string | null;
  warnMinutes: number;
  limitMinutes: number;
}

/** Regla más específica: sitio + tipo > global + tipo > sitio genérica > global genérica. */
export function pickOverstayRule<T extends OverstayRuleLike>(rules: T[], siteId: string, personType: string): T | null {
  const score = (r: T) =>
    (r.personType === personType ? 2 : r.personType === null ? 0 : -100) + (r.siteId === siteId ? 1 : r.siteId === null ? 0 : -100);
  const ranked = rules.map((r) => ({ r, s: score(r) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s);
  return ranked[0]?.r ?? null;
}

export type StayLevel = "ok" | "warn" | "over";

export function stayLevel(minutes: number, rule: Pick<OverstayRuleLike, "warnMinutes" | "limitMinutes"> | null): StayLevel {
  if (!rule) return "ok";
  if (minutes >= rule.limitMinutes) return "over";
  if (minutes >= rule.warnMinutes) return "warn";
  return "ok";
}

/** Largo máximo de un código escaneado (QR de cita, gafete firmado o código de barras). */
export const MAX_SCAN_LENGTH = 512;

/** Gafete o QR de visita: identifica qué escaneó el guardia. */
export function classifyScan(raw: string): { kind: "visit"; token: string; sig: string | null } | { kind: "code"; value: string } {
  const v = raw.trim();
  // Nada legítimo pasa de 512 caracteres: se corta antes de cualquier expresión regular (SEC-019)
  if (v.length > MAX_SCAN_LENGTH) return { kind: "code", value: v.slice(0, MAX_SCAN_LENGTH) };
  // `SCA-VISITA:<token>[.<firma>]` o la URL `…/v/<token>[.<firma>]` (firma desde SEC-023;
  // sin firma solo citas anteriores). Sin `.*`: se toma lo que sigue al último `/v/`.
  const slash = v.lastIndexOf("/v/");
  const tail = v.startsWith("SCA-VISITA:") ? v.slice("SCA-VISITA:".length) : slash >= 0 ? v.slice(slash + 3) : null;
  // Clases disjuntas de largo acotado sobre ≤512 caracteres: sin retroceso catastrófico (prueba ReDoS)
  // eslint-disable-next-line security/detect-unsafe-regex
  const m = tail === null ? null : /^([A-Za-z0-9_-]{16,64})(?:\.([A-Za-z0-9_-]{22}))?$/.exec(tail);
  if (m) return { kind: "visit", token: m[1]!, sig: m[2] ?? null };
  return { kind: "code", value: v };
}
