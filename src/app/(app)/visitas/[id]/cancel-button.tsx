"use client";
import { useState, useTransition } from "react";
import { Ban, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cancelVisitAction } from "../actions";

export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Imprimir
    </Button>
  );
}

export function CancelVisitButton({ visitId }: { visitId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Button
        variant="destructive"
        disabled={pending}
        onClick={() => {
          if (!confirm("¿Cancelar la cita? El QR dejará de funcionar.")) return;
          start(async () => {
            const r = await cancelVisitAction(visitId);
            if (r.error) setError(r.error);
          });
        }}
      >
        <Ban /> Cancelar cita
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
