/** Reglas puras de enmiendas a registros cerrados (D-051). */

export const AMENDABLE_FIELDS = ["entryAt", "exitAt", "badgeReturned", "companySnapshot", "notes"] as const;
export type AmendableField = (typeof AMENDABLE_FIELDS)[number];

export const AMENDABLE_LABEL: Record<AmendableField, string> = {
  entryAt: "Hora de entrada",
  exitAt: "Hora de salida",
  badgeReturned: "Gafete devuelto",
  companySnapshot: "Empresa",
  notes: "Observaciones",
};

export type AmendValue = string | boolean | null;
export interface AmendableState {
  entryAt: string; // ISO
  exitAt: string | null; // ISO
  badgeReturned: boolean | null;
  companySnapshot: string | null;
  notes: string | null;
}
export type Changes = Partial<Record<AmendableField, { from: AmendValue; to: AmendValue }>>;

/** Cambios efectivos entre el estado actual y lo solicitado; valida coherencia de horas. */
export function diffAmendment(current: AmendableState, requested: Partial<AmendableState>, now: Date): { changes: Changes; error: string | null } {
  const changes: Changes = {};
  for (const f of AMENDABLE_FIELDS) {
    if (!(f in requested)) continue;
    const to = requested[f] ?? null;
    const from = current[f] ?? null;
    const same = f === "entryAt" || f === "exitAt" ? (from ? new Date(from as string).getTime() : null) === (to ? new Date(to as string).getTime() : null) : from === to;
    if (!same) changes[f] = { from, to };
  }
  if (Object.keys(changes).length === 0) return { changes, error: "No hay cambios respecto al registro." };
  const entry = new Date((requested.entryAt ?? current.entryAt) as string);
  const exitRaw = "exitAt" in requested ? requested.exitAt : current.exitAt;
  if (Number.isNaN(entry.getTime())) return { changes, error: "Hora de entrada inválida." };
  if (entry > now) return { changes, error: "La hora de entrada no puede estar en el futuro." };
  if (!exitRaw) return { changes, error: "Un registro cerrado debe conservar su hora de salida." };
  const exit = new Date(exitRaw);
  if (Number.isNaN(exit.getTime())) return { changes, error: "Hora de salida inválida." };
  if (exit > now) return { changes, error: "La hora de salida no puede estar en el futuro." };
  if (exit < entry) return { changes, error: "La salida no puede ser anterior a la entrada." };
  return { changes, error: null };
}
