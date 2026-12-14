"use client";
import { CameraCapture } from "./camera-capture";

interface Props {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  max?: number;
  error?: string;
  hint?: string;
}

/** Varias fotos (hasta `max`): cada captura abre un espacio para la siguiente. */
export function PhotoSet({ label, values, onChange, max = 3, error, hint }: Props) {
  const slots = Math.min(max, values.length + 1);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {Array.from({ length: slots }, (_, i) => (
        <CameraCapture
          key={i}
          label={`${label} ${i + 1}`}
          value={values[i] ?? null}
          onChange={(v) => {
            const next = [...values];
            if (v) next[i] = v;
            else next.splice(i, 1);
            onChange(next.filter(Boolean));
          }}
          error={i === 0 ? error : undefined}
          hint={i === 0 ? hint : undefined}
        />
      ))}
    </div>
  );
}
