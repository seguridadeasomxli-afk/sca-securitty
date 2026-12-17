import { describeBlock } from "@/lib/modules/resolve";
import type { MatrixRow } from "@/lib/modules/admin";

/** Fila de la matriz serializable para el cliente. */
export interface MatrixView {
  key: string;
  parentKey: string | null;
  name: string;
  description: string;
  scope: "checkpoint" | "site";
  dependsOn: string[];
  editable: boolean;
  note: string | null;
  own: { state: "ACTIVE" | "INACTIVE"; validFrom: string | null; validUntil: string | null; schedule: { days: number[]; from: string; to: string }[] | null; reason: string } | null;
  effective: { enabled: boolean; origin: string; why: string } | null;
}

export function toMatrixView(r: MatrixRow): MatrixView {
  return {
    key: r.def.key,
    parentKey: r.def.parentKey,
    name: r.def.name,
    description: r.def.description,
    scope: r.def.scope,
    dependsOn: [...r.def.dependsOn],
    editable: r.editable,
    note: r.note,
    own: r.own
      ? {
          state: r.own.state,
          validFrom: r.own.validFrom?.toISOString() ?? null,
          validUntil: r.own.validUntil?.toISOString() ?? null,
          schedule: r.own.schedule ?? null,
          reason: r.own.reason ?? "",
        }
      : null,
    effective: r.effective
      ? { enabled: r.effective.enabled, origin: r.effective.origin, why: r.effective.enabled ? "" : describeBlock({ ...r.effective, causes: r.effective.causes.filter((c) => c.code !== "permission") }) }
      : null,
  };
}
