/** Reglas puras de la cola sin conexión de caseta (D-048). */

/** Antigüedad máxima de un registro capturado sin conexión. */
export const OFFLINE_MAX_AGE_HOURS = 72;
/** Tolerancia de reloj del dispositivo hacia el futuro. */
export const OFFLINE_CLOCK_SKEW_MS = 5 * 60_000;

export const OFFLINE_KINDS = ["employeeEntry", "employeeExit", "externalEntry", "exit"] as const;
export type OfflineKind = (typeof OFFLINE_KINDS)[number];

export const OFFLINE_KIND_LABEL: Record<OfflineKind, string> = {
  employeeEntry: "Entrada de empleado",
  employeeExit: "Salida de empleado",
  externalEntry: "Entrada de visitante / contratista / proveedor",
  exit: "Salida de persona",
};

/** Valida la hora de captura del dispositivo. Devuelve el motivo del rechazo o null. */
export function capturedAtError(capturedAt: Date, now: Date): string | null {
  if (Number.isNaN(capturedAt.getTime())) return "Hora de captura inválida.";
  if (capturedAt.getTime() > now.getTime() + OFFLINE_CLOCK_SKEW_MS) return "La hora del dispositivo está adelantada; revisa el reloj de la tableta.";
  if (now.getTime() - capturedAt.getTime() > OFFLINE_MAX_AGE_HOURS * 3_600_000) {
    return `El registro tiene más de ${OFFLINE_MAX_AGE_HOURS} h sin sincronizar; captúralo de nuevo con autorización del supervisor.`;
  }
  return null;
}

/** La salida nunca puede quedar antes de la entrada. */
export function clampExitTime(exitAt: Date, entryAt: Date): Date {
  return exitAt.getTime() < entryAt.getTime() ? entryAt : exitAt;
}

/**
 * Acción del registro de módulos que exige cada tipo de registro sin conexión. Las salidas no
 * exigen nada en la tableta: cierran lo que ya está dentro y el servidor decide (closesOpen).
 */
export function offlineActionKey(kind: OfflineKind, payload: Record<string, unknown>): string | null {
  if (kind === "employeeEntry") return "pedestrian.entry.employee";
  if (kind === "externalEntry") {
    const t = typeof payload.personType === "string" ? payload.personType.toLowerCase() : "";
    return /^(visitor|contractor|supplier)$/.test(t) ? `pedestrian.entry.${t}` : "pedestrian.entry.visitor";
  }
  return null;
}

/** Motivo para no encolar según la copia local de la configuración (null = se puede encolar). */
export function offlineBlockReason(kind: OfflineKind, payload: Record<string, unknown>, keys: readonly string[] | null): string | null {
  if (!keys) return null; // sin copia local: decide el servidor al sincronizar
  if (!keys.includes("offline.queue")) return "La captura sin conexión está desactivada en esta caseta.";
  const key = offlineActionKey(kind, payload);
  if (key && !keys.includes(key)) return "Esta acción está desactivada en esta caseta; no se puede guardar sin conexión.";
  return null;
}
