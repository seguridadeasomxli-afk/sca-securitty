"use client";
import { Check, X } from "lucide-react";
import { VEHICLE_CHECK } from "@/lib/labels";
import { cn } from "@/lib/utils";

interface Props {
  value: Record<string, boolean>;
  onChange: (v: Record<string, boolean>) => void;
}

/** Revisión visual simple: cada punto inicia «bien»; un toque lo marca con observación. */
export function VehicleChecklist({ value, onChange }: Props) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {Object.entries(VEHICLE_CHECK).map(([key, text]) => {
        const ok = value[key] !== false;
        return (
          <li key={key}>
            <button
              type="button"
              role="switch"
              aria-checked={ok}
              onClick={() => onChange({ ...value, [key]: !ok })}
              className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg border-2 px-3 text-left text-sm font-medium", ok ? "border-success/50" : "border-destructive bg-destructive/10")}
            >
              {ok ? <Check className="size-5 shrink-0 text-success" /> : <X className="size-5 shrink-0 text-destructive" />}
              <span className="flex-1">{text}</span>
              <span className="text-xs text-muted-foreground">{ok ? "Bien" : "Con observación"}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function defaultChecklist(): Record<string, boolean> {
  return Object.fromEntries(Object.keys(VEHICLE_CHECK).map((k) => [k, true]));
}
