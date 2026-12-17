"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Campo personalizado tal como lo recibe un formulario de caseta (C7). */
export interface CustomFieldUi {
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "DATE" | "LIST" | "BOOLEAN";
  required: boolean;
  help: string;
  appliesTo: string[];
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  maxLength?: number;
}

export type CustomValues = Record<string, string | boolean>;

/** Solo los campos que aplican al tipo elegido (tipo de persona o comportamiento del movimiento). */
export function fieldsFor(fields: readonly CustomFieldUi[], appliesTo?: string | null): CustomFieldUi[] {
  return fields.filter((f) => !appliesTo || !f.appliesTo.length || f.appliesTo.includes(appliesTo));
}

/** Valores a enviar: solo los campos visibles y con valor. El servidor vuelve a validar. */
export function customPayload(fields: readonly CustomFieldUi[], values: CustomValues): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (f.type === "BOOLEAN") out[f.key] = v === true;
    else if (typeof v === "string" && v.trim()) out[f.key] = v.trim();
  }
  return out;
}

export function CustomFieldInputs({ fields, values, onChange, errors }: { fields: readonly CustomFieldUi[]; values: CustomValues; onChange: (v: CustomValues) => void; errors?: string | null }) {
  if (!fields.length) return null;
  const set = (k: string, v: string | boolean) => onChange({ ...values, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-testid="custom-fields">
      {fields.map((f) => {
        const id = `cf-${f.key}`;
        const label = (
          <Label htmlFor={id}>
            {f.label}
            {f.required && <span className="text-destructive"> *</span>}
          </Label>
        );
        const v = values[f.key];
        return (
          <div key={f.key} className="space-y-2">
            {f.type === "BOOLEAN" ? (
              <label className="flex min-h-12 items-center gap-3 text-base">
                <input id={id} type="checkbox" className="h-6 w-6" checked={v === true} onChange={(e) => set(f.key, e.target.checked)} />
                {f.label}
              </label>
            ) : (
              <>
                {label}
                {f.type === "LIST" ? (
                  <select id={id} className="h-12 w-full rounded-md border bg-background px-3 text-base" value={typeof v === "string" ? v : ""} onChange={(e) => set(f.key, e.target.value)} required={f.required}>
                    <option value="">Selecciona…</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={id}
                    className="h-12 text-base"
                    type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"}
                    inputMode={f.type === "NUMBER" ? "decimal" : undefined}
                    min={f.min}
                    max={f.max}
                    maxLength={f.maxLength ?? 500}
                    required={f.required}
                    value={typeof v === "string" ? v : ""}
                    onChange={(e) => set(f.key, e.target.value)}
                  />
                )}
              </>
            )}
            {f.help && <p className="text-sm text-muted-foreground">{f.help}</p>}
          </div>
        );
      })}
      {errors && <p className="text-sm font-medium text-destructive sm:col-span-2">{errors}</p>}
    </div>
  );
}
