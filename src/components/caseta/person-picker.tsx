"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { BadgeCheck, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface PersonPickValue {
  kind: "employee" | "record";
  value: string;
  label: string;
}

interface Option {
  id: string;
  label: string;
  detail?: string;
}

interface Props {
  label: string;
  value: PersonPickValue | null;
  onChange: (v: PersonPickValue | null) => void;
  /** Busca personas dentro del sitio (registradas en caseta) que aún no estén en un vehículo. */
  searchInside: (q: string) => Promise<Option[]>;
  /** Valida el gafete o número de empleado y devuelve su nombre. */
  resolveEmployee: (code: string) => Promise<{ label: string } | { error: string }>;
  error?: string;
  autoFocus?: boolean;
}

/**
 * Conductor u ocupante: empleado (escanea gafete o escribe su número; se registra su entrada
 * con el vehículo) o persona ya registrada dentro (visitante, proveedor, contratista).
 */
export function PersonPicker({ label, value, onChange, searchInside, resolveEmployee, error, autoFocus }: Props) {
  const [mode, setMode] = useState<"employee" | "record">("employee");
  const [text, setText] = useState("");
  const [results, setResults] = useState<Option[]>([]);
  const [pending, start] = useTransition();
  const [empError, setEmpError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (mode !== "record") return;
    if (timer.current) clearTimeout(timer.current);
    if (text.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(() => start(async () => setResults(await searchInside(text))), 250);
  }, [text, mode, searchInside]);

  if (value) {
    return (
      <div className="space-y-1">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex min-h-12 items-center gap-3 rounded-lg border-2 border-primary bg-primary/5 px-3">
          {value.kind === "employee" ? <BadgeCheck className="size-5 text-primary" /> : <UserRound className="size-5 text-primary" />}
          <span className="flex-1 font-semibold">{value.label}</span>
          <span className="text-xs text-muted-foreground">{value.kind === "employee" ? "Empleado" : "Registrado dentro"}</span>
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(null)} aria-label={`Quitar ${value.label}`}>
            <X />
          </Button>
        </div>
      </div>
    );
  }

  const addEmployee = () => {
    const v = text.trim();
    if (!v) return;
    setEmpError(null);
    start(async () => {
      const r = await resolveEmployee(v);
      if ("error" in r) {
        setEmpError(r.error);
        return;
      }
      onChange({ kind: "employee", value: v, label: r.label });
      setText("");
    });
  };

  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{label}</span>
      <div className="grid grid-cols-2 gap-2" role="tablist" aria-label={`${label}: tipo`}>
        {(
          [
            ["employee", "Empleado (gafete o nº)"],
            ["record", "Persona ya registrada"],
          ] as const
        ).map(([k, t]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={mode === k}
            onClick={() => {
              setMode(k);
              setText("");
            }}
            className={cn("h-10 rounded-md border text-sm font-medium", mode === k ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
          >
            {t}
          </button>
        ))}
      </div>
      {mode === "employee" ? (
        <div className="flex gap-2">
          <Input
            className="h-12 text-base uppercase"
            placeholder="Escanea el gafete o escribe el número de empleado"
            aria-label={`${label}: gafete o número de empleado`}
            value={text}
            autoFocus={autoFocus}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addEmployee();
              }
            }}
            autoComplete="off"
          />
          <Button type="button" size="lg" className="h-12" onClick={addEmployee} disabled={!text.trim() || pending}>
            Agregar
          </Button>
        </div>
      ) : (
        <div className="space-y-1">
          <Input
            className="h-12 text-base"
            placeholder="Nombre, empresa o folio de gafete"
            aria-label={`${label}: buscar persona registrada`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
          {text.trim().length >= 2 && (
            <ul className="divide-y rounded-md border" aria-busy={pending}>
              {results.length === 0 && <li className="p-3 text-sm text-muted-foreground">{pending ? "Buscando…" : "Sin coincidencias. Registra primero su entrada como persona."}</li>}
              {results.map((r) => (
                <li key={r.id}>
                  <button type="button" className="flex min-h-12 w-full flex-col items-start px-3 py-2 text-left hover:bg-accent" onClick={() => onChange({ kind: "record", value: r.id, label: r.label })}>
                    <span className="font-medium">{r.label}</span>
                    {r.detail && <span className="text-xs text-muted-foreground">{r.detail}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {(empError ?? error) && <p className="text-sm text-destructive">{empError ?? error}</p>}
    </div>
  );
}
