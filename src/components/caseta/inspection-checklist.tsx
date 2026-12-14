"use client";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CTPAT_POINTS } from "@/lib/ctpat";
import { cn } from "@/lib/utils";
import { CameraCapture } from "./camera-capture";

export interface InspectionDraftItem {
  point: number;
  ok: boolean | null;
  notes: string;
  photo: string | null;
}

export const newInspection = (): InspectionDraftItem[] => CTPAT_POINTS.map((p) => ({ point: p.point, ok: null, notes: "", photo: null }));

interface Props {
  value: InspectionDraftItem[];
  onChange: (v: InspectionDraftItem[]) => void;
  errors?: Record<string, string>;
  errorKey?: string;
}

/** Inspección CTPAT / OEA de 17 puntos: cada punto se marca «Bien» o «Hallazgo» (con nota y foto). */
export function InspectionChecklist({ value, onChange, errors = {}, errorKey = "inspection" }: Props) {
  const set = (point: number, patch: Partial<InspectionDraftItem>) => onChange(value.map((it) => (it.point === point ? { ...it, ...patch } : it)));
  const pending = value.filter((i) => i.ok === null).length;
  const failed = value.filter((i) => i.ok === false).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-semibold">{17 - pending} de 17 revisados</span>
          {failed > 0 && <span className="ml-2 font-semibold text-destructive">{failed} con hallazgo · la inspección será RECHAZADA</span>}
        </p>
        <Button type="button" variant="outline" onClick={() => onChange(value.map((i) => (i.ok === null ? { ...i, ok: true } : i)))} disabled={pending === 0}>
          <Check /> Marcar pendientes como «Bien»
        </Button>
      </div>
      <ol className="space-y-2">
        {CTPAT_POINTS.map((p, idx) => {
          const it = value.find((x) => x.point === p.point)!;
          const errNotes = errors[`${errorKey}.items.${idx}.notes`];
          const errPhoto = errors[`${errorKey}.items.${idx}.photo`];
          return (
            <li key={p.point} className={cn("rounded-lg border-2 p-2", it.ok === false ? "border-destructive bg-destructive/5" : it.ok ? "border-success/50" : "border-border")}>
              <div className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold">{p.point}</span>
                <span className="flex-1 font-medium">{p.name}</span>
                <div className="flex gap-1" role="radiogroup" aria-label={`Punto ${p.point}: ${p.name}`}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={it.ok === true}
                    onClick={() => set(p.point, { ok: true })}
                    className={cn("flex h-11 items-center gap-1 rounded-md border-2 px-3 text-sm font-semibold", it.ok === true ? "border-success bg-success text-success-foreground" : "bg-card")}
                  >
                    <Check className="size-4" /> Bien
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={it.ok === false}
                    onClick={() => set(p.point, { ok: false })}
                    className={cn("flex h-11 items-center gap-1 rounded-md border-2 px-3 text-sm font-semibold", it.ok === false ? "border-destructive bg-destructive text-destructive-foreground" : "bg-card")}
                  >
                    <X className="size-4" /> Hallazgo
                  </button>
                </div>
              </div>
              {it.ok === false && (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Input className="h-12" placeholder="Describe el hallazgo" aria-label={`Hallazgo del punto ${p.point}`} value={it.notes} onChange={(e) => set(p.point, { notes: e.target.value })} />
                    {errNotes && <p className="text-sm text-destructive">{errNotes}</p>}
                  </div>
                  <CameraCapture label={`Foto del punto ${p.point}`} value={it.photo} onChange={(ph) => set(p.point, { photo: ph })} error={errPhoto} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {(errors[`${errorKey}.items`] ?? errors[errorKey]) && <p className="text-sm text-destructive">{errors[`${errorKey}.items`] ?? errors[errorKey]}</p>}
    </div>
  );
}

/** null si faltan puntos por revisar. */
export function inspectionPayload(v: InspectionDraftItem[], notes?: string) {
  if (v.some((i) => i.ok === null)) return null;
  return { items: v.map((i) => ({ point: i.point, ok: i.ok!, notes: i.notes || null, photo: i.ok ? null : (i.photo ?? "") })), notes: notes || null };
}
