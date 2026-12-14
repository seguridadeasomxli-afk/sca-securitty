"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startMusterAction } from "./actions";

export function StartMusterButton({ siteId, siteName }: { siteId: string; siteName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <Button size="xl" variant="destructive" className="h-20 w-full text-xl" onClick={() => setConfirm(true)}>
        <Siren className="!size-8" /> Iniciar evacuación · {siteName}
      </Button>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border-2 border-destructive p-4">
      <p className="text-lg font-semibold">¿Generar la lista de evacuación de {siteName}?</p>
      <p className="text-sm text-muted-foreground">Se listan todas las personas con entrada abierta en este momento. Queda registrado en auditoría.</p>
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button
          size="lg"
          variant="destructive"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await startMusterAction(siteId);
              if (!r.ok) return setError(r.error);
              router.push(`/monitor/evacuacion/${r.musterId}`);
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Siren />} Sí, generar lista
        </Button>
        <Button size="lg" variant="outline" onClick={() => setConfirm(false)}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
