/** Reglas puras de turnos (probadas en unitarias). */

export interface ShiftWindow {
  id: string;
  name: string;
  startTime: string; // "HH:MM" hora local del sitio
  endTime: string;
}

export function toMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** ¿El minuto local `minute` (0–1439) cae en el turno? Soporta turnos que cruzan medianoche. */
export function inShift(s: Pick<ShiftWindow, "startTime" | "endTime">, minute: number): boolean {
  const a = toMinutes(s.startTime);
  const b = toMinutes(s.endTime);
  if (a === b) return true; // turno de 24 h
  return a < b ? minute >= a && minute < b : minute >= a || minute < b;
}

/**
 * Turno al que corresponde una entrega hecha en el minuto local `minute`.
 * Se entrega al final del turno (o poco después), así que se busca el turno
 * vigente 30 minutos antes; si ninguno coincide, el vigente ahora.
 */
export function shiftForHandover<T extends ShiftWindow>(shifts: T[], minute: number): T | null {
  const before = (minute - 30 + 1440) % 1440;
  return shifts.find((s) => inShift(s, before)) ?? shifts.find((s) => inShift(s, minute)) ?? null;
}

/** Inicio del periodo que cubre la entrega: la última entrega de la caseta o, sin ella, hasta 12 h atrás. */
export function handoverPeriodStart(lastHandoverAt: Date | null, now: Date, maxHours = 12): Date {
  const floor = new Date(now.getTime() - maxHours * 3600_000);
  return lastHandoverAt && lastHandoverAt > floor ? lastHandoverAt : floor;
}
