"use client";
import { useState, useTransition } from "react";
import { Check, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { yardLocationAction } from "../carga/actions";

/** Edición en línea del cajón de un remolque en patio. */
export function YardLocation({ yardStayId, location }: { yardStayId: string; location: string | null }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(location ?? "");
  const [saved, setSaved] = useState(location);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline">
        <Pencil className="size-3" /> {saved ? `Cajón ${saved}` : "Asignar cajón"}
      </button>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await yardLocationAction({ yardStayId, location: value });
          if (!r.ok) return setError(r.error);
          setSaved(value.trim());
          setEditing(false);
        });
      }}
    >
      <Input aria-label="Cajón" value={value} onChange={(e) => setValue(e.target.value)} maxLength={40} className="h-10 w-28" autoFocus />
      <Button size="sm" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Check />} Guardar
      </Button>
      {error && <span className="text-sm text-destructive">{error}</span>}
    </form>
  );
}
