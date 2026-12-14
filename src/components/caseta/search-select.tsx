"use client";
import { useId, useMemo, useState } from "react";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { normalizeName } from "@/lib/access/rules";

export interface SearchOption {
  id: string;
  label: string;
  detail?: string;
}

interface Props {
  options: SearchOption[];
  value: string | null;
  onChange: (id: string | null, label: string) => void;
  placeholder?: string;
  /** Permite texto libre cuando no hay coincidencia (p. ej. empresa no registrada) */
  freeText?: string;
  onFreeText?: (text: string) => void;
  error?: string;
  id?: string;
}

/** Combo con búsqueda (sin acentos) pensado para tablet: lista grande y táctil. */
export function SearchSelect({ options, value, onChange, placeholder, freeText, onFreeText, error, id }: Props) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const selected = options.find((o) => o.id === value) ?? null;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const q = normalizeName(query);
    if (!q) return options.slice(0, 8);
    const words = q.split(" ");
    return options.filter((o) => words.every((w) => normalizeName(`${o.label} ${o.detail ?? ""}`).includes(w))).slice(0, 8);
  }, [options, query]);

  const display = selected ? selected.label : freeText ?? query;

  return (
    <div className="relative">
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={!!error}
          className={cn("h-12 pr-20 text-base", error && "border-destructive")}
          placeholder={placeholder}
          value={open ? query : display}
          onFocus={() => {
            setQuery(selected ? "" : (freeText ?? ""));
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (selected) onChange(null, "");
            onFreeText?.(e.target.value);
          }}
          autoComplete="off"
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1 text-muted-foreground">
          {(selected || freeText) && (
            <button
              type="button"
              className="rounded p-1 hover:bg-accent"
              aria-label="Limpiar"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null, "");
                onFreeText?.("");
                setQuery("");
              }}
            >
              <X className="size-4" />
            </button>
          )}
          <ChevronsUpDown className="size-4" />
        </div>
      </div>
      {open && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-card p-1 shadow-lg">
          {matches.length === 0 ? (
            <li className="px-3 py-3 text-sm text-muted-foreground">{onFreeText ? "Sin coincidencias: se usará el texto escrito." : "Sin coincidencias."}</li>
          ) : (
            matches.map((o) => (
              <li
                key={o.id}
                role="option"
                aria-selected={o.id === value}
                className="flex cursor-pointer items-center gap-2 rounded px-3 py-3 hover:bg-accent"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(o.id, o.label);
                  onFreeText?.("");
                  setOpen(false);
                }}
              >
                <Check className={cn("size-4 shrink-0", o.id === value ? "opacity-100" : "opacity-0")} />
                <span>
                  <span className="block font-medium">{o.label}</span>
                  {o.detail && <span className="block text-xs text-muted-foreground">{o.detail}</span>}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
      {error && <p className="mt-1 text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}
