"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { SealList, newSeal, sealsPayload, type SealDraft } from "@/components/caseta/seal-list";
import { dockActionAction } from "../actions";

interface Props {
  checkpointId: string;
  cargoAccessId: string;
  docks: { id: string; name: string }[];
  dockId: string | null;
  arrived: boolean;
  released: boolean;
  isLoad: boolean;
}

/** Asignación de andén, llegada y liberación (con sellos colocados si es carga). */
export function DockPanel({ checkpointId, cargoAccessId, docks, dockId, arrived, released, isLoad }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState(dockId ?? "");
  const [seals, setSeals] = useState<SealDraft[]>(() => [newSeal(0)]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const run = (input: Record<string, unknown>) => {
    setError(null);
    setMessage(null);
    setErrors({});
    start(async () => {
      const r = await dockActionAction({ checkpointId, cargoAccessId, ...input });
      if (!r.ok) {
        setError(r.error);
        setErrors(r.fields ?? {});
        return;
      }
      setMessage(r.message);
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Andén</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {message && (
          <p role="status" className="flex items-center gap-2 rounded-md bg-success/10 p-3 text-sm font-medium text-success">
            <CheckCircle2 className="size-5" /> {message}
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        {!arrived && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="dock">Andén asignado</Label>
              <NativeSelect id="dock" value={selected} onChange={(e) => setSelected(e.target.value)} className="h-12 min-w-48 text-base">
                <option value="">Selecciona…</option>
                {docks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button size="lg" variant="outline" disabled={pending || !selected || selected === dockId} onClick={() => run({ action: "assign", dockId: selected })}>
              Asignar andén
            </Button>
            <Button size="lg" disabled={pending || !dockId} onClick={() => run({ action: "arrive" })}>
              {pending && <Loader2 className="animate-spin" />} Registrar llegada a andén
            </Button>
          </div>
        )}
        {arrived && !released && (
          <div className="space-y-4">
            {isLoad && <SealList label="Sellos colocados al terminar la carga" value={seals} onChange={setSeals} errors={errors} errorKey="loadingSeals" />}
            <Button
              size="lg"
              disabled={pending}
              onClick={() => run({ action: "release", loadingSeals: isLoad ? sealsPayload(seals) : [] })}
            >
              {pending && <Loader2 className="animate-spin" />} Liberar de andén
            </Button>
          </div>
        )}
        {released && <p className="text-sm text-muted-foreground">La unidad ya fue liberada de andén.</p>}
      </CardContent>
    </Card>
  );
}
