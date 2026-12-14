"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DoorOpen } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { CHECKPOINT_MODALITY } from "@/lib/labels";
import { selectCheckpointAction } from "./actions";

interface Option {
  id: string;
  name: string;
  modality: string;
  siteName: string;
}

export function CheckpointPicker({ options }: { options: Option[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const sites = Array.from(new Set(options.map((o) => o.siteName)));
  if (options.length === 0) {
    return <Alert variant="warning">No tienes casetas asignadas. Pide al administrador que te asigne una.</Alert>;
  }
  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive">{error}</Alert>}
      {sites.map((site) => (
        <section key={site}>
          <h2 className="mb-3 text-lg font-semibold">{site}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {options
              .filter((o) => o.siteName === site)
              .map((o) => (
                <button
                  key={o.id}
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await selectCheckpointAction(o.id);
                      if (!r.ok) setError(r.error);
                      else router.replace("/caseta");
                    })
                  }
                  className="flex items-center gap-4 rounded-lg border-2 bg-card p-5 text-left transition-colors hover:border-primary disabled:opacity-50"
                >
                  <DoorOpen className="size-8 shrink-0 text-primary" />
                  <span>
                    <span className="block text-base font-semibold">{o.name}</span>
                    <span className="text-sm text-muted-foreground">{CHECKPOINT_MODALITY[o.modality] ?? o.modality}</span>
                  </span>
                </button>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
