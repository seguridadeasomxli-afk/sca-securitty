"use client";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { SEAL_TYPE } from "@/lib/labels";
import { CameraCapture } from "./camera-capture";

export interface SealDraft {
  number: string;
  type: string;
  position: string;
  photo: string | null;
}

export const newSeal = (i = 0): SealDraft => ({ number: "", type: i === 0 ? "BOLT" : "CABLE", position: i === 0 ? "Puerta derecha" : "Puerta izquierda", photo: null });

const POSITIONS = ["Puerta derecha", "Puerta izquierda", "Manija", "Ventila", "Otra"];

interface Props {
  label: string;
  value: SealDraft[];
  onChange: (v: SealDraft[]) => void;
  max?: number;
  errors?: Record<string, string>;
  /** Prefijo de los errores del servidor (p. ej. "seals" o "loadingSeals"). */
  errorKey?: string;
  /** Tipos ofrecidos según el catálogo de sistema (C6); por omisión, todos. */
  types?: { value: string; label: string }[];
}

/** Captura de sellos de seguridad: número, tipo, posición y foto de cada uno. */
export function SealList({ label, value, onChange, max = 6, errors = {}, errorKey = "seals", types }: Props) {
  const typeOptions = types ?? Object.entries(SEAL_TYPE).map(([v, l]) => ({ value: v, label: l }));
  const set = (i: number, patch: Partial<SealDraft>) => onChange(value.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{label}</span>
        <Button type="button" variant="outline" onClick={() => { const n = newSeal(value.length); onChange([...value, typeOptions.some((t) => t.value === n.type) ? n : { ...n, type: typeOptions[0]?.value ?? n.type }]); }} disabled={value.length >= max}>
          <Plus /> Agregar sello
        </Button>
      </div>
      {value.length === 0 && <p className="text-sm text-muted-foreground">Sin sellos.</p>}
      {value.map((s, i) => (
        <div key={i} className="space-y-3 rounded-lg border p-3">
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
            <Input
              className="h-12 text-lg font-bold uppercase tracking-wider"
              placeholder={`Número del sello ${i + 1}`}
              aria-label={`Número del sello ${i + 1}`}
              value={s.number}
              onChange={(e) => set(i, { number: e.target.value.toUpperCase() })}
              autoComplete="off"
            />
            <NativeSelect className="h-12" aria-label={`Tipo del sello ${i + 1}`} value={s.type} onChange={(e) => set(i, { type: e.target.value })}>
              {typeOptions.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect className="h-12" aria-label={`Posición del sello ${i + 1}`} value={s.position} onChange={(e) => set(i, { position: e.target.value })}>
              {POSITIONS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </NativeSelect>
            <Button type="button" variant="ghost" size="icon" className="h-12 w-12" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Quitar sello ${i + 1}`}>
              <Trash2 />
            </Button>
          </div>
          <CameraCapture label={`Foto del sello ${i + 1}`} value={s.photo} onChange={(p) => set(i, { photo: p })} error={errors[`${errorKey}.${i}.photo`]} />
          {(errors[`${errorKey}.${i}.number`] ?? errors[`${errorKey}.${i}.type`]) && (
            <p className="text-sm text-destructive">{errors[`${errorKey}.${i}.number`] ?? errors[`${errorKey}.${i}.type`]}</p>
          )}
        </div>
      ))}
      {errors[errorKey] && <p className="text-sm text-destructive">{errors[errorKey]}</p>}
    </div>
  );
}

/** Convierte borradores al formato del servidor (las fotos faltantes las marca el esquema). */
export function sealsPayload(v: SealDraft[]) {
  return v.map((s) => ({ number: s.number, type: s.type, position: s.position || null, photo: s.photo ?? "" }));
}
