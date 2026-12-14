"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ResultCard } from "@/components/caseta/result-card";
import { VehicleChecklist, defaultChecklist } from "@/components/caseta/vehicle-checklist";
import { vehicleExitAction } from "../../actions";

interface Props {
  checkpointId: string;
  vehicle: {
    id: string;
    plate: string;
    category: string;
    description: string;
    driverName: string;
    entry: string;
    stay: string;
    parkingSpot: string | null;
    photoUrl: string | null;
  };
  occupants: { id: string; name: string; type: string; closable: boolean; reason: string | null }[];
  blockedMessage?: string | null;
}

export function VehicleExitForm({ checkpointId, vehicle, occupants, blockedMessage }: Props) {
  const [pending, start] = useTransition();
  const [close, setClose] = useState<string[]>(occupants.filter((o) => o.closable).map((o) => o.id));
  const [checklist, setChecklist] = useState(defaultChecklist);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);

  if (done) {
    return <ResultCard tone="success" title={done.message} warnings={done.warnings} links={[{ href: "/caseta", label: "Volver a caseta" }, { href: "/caseta/salida?tipo=vehiculos", label: "Otra salida" }]} />;
  }
  if (blockedMessage) return <Alert variant="warning" className="text-base">{blockedMessage}</Alert>;

  const submit = () => {
    setError(null);
    start(async () => {
      const r = await vehicleExitAction({ checkpointId, vehicleAccessId: vehicle.id, closeRecordIds: close, checklist, exitNotes: notes || null });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setDone({ message: r.message, warnings: r.warnings });
      window.scrollTo({ top: 0 });
    });
  };

  return (
    <div className="space-y-6">
      {error && <Alert variant="destructive" className="text-base font-semibold">{error}</Alert>}
      <Card>
        <CardContent className="flex flex-wrap gap-4 p-4">
          {vehicle.photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={vehicle.photoUrl} alt="Foto de entrada del vehículo" className="h-28 w-40 rounded-md object-cover" />
          )}
          <div className="space-y-1">
            <p className="text-3xl font-bold tracking-widest">{vehicle.plate}</p>
            <p className="text-muted-foreground">
              {vehicle.category} · {vehicle.description}
            </p>
            <p>Conduce: {vehicle.driverName}</p>
            <p className="text-sm text-muted-foreground">Entrada: {vehicle.entry}</p>
            <p className="font-semibold">
              Permanencia: {vehicle.stay}
              {vehicle.parkingSpot ? ` · cajón ${vehicle.parkingSpot}` : ""}
            </p>
          </div>
        </CardContent>
      </Card>

      {occupants.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Personas que llegaron en el vehículo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {occupants.map((o) =>
              o.closable ? (
                <label key={o.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3">
                  <input
                    type="checkbox"
                    className="size-6"
                    checked={close.includes(o.id)}
                    onChange={(e) => setClose((x) => (e.target.checked ? [...x, o.id] : x.filter((y) => y !== o.id)))}
                  />
                  <span className="flex-1 font-medium">{o.name}</span>
                  <span className="text-sm text-muted-foreground">{o.type} · sale con el vehículo</span>
                </label>
              ) : (
                <div key={o.id} className="flex min-h-12 items-center gap-3 rounded-lg border border-warning px-3">
                  <span className="flex-1 font-medium">{o.name}</span>
                  <Link href={`/caseta/salida/${o.id}`} className="text-sm font-semibold text-primary underline">
                    Registrar su salida ({o.reason})
                  </Link>
                </div>
              ),
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Revisión visual a la salida</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <VehicleChecklist value={checklist} onChange={setChecklist} />
          <div className="space-y-2">
            <Label htmlFor="exitNotes">Observaciones de salida</Label>
            <Textarea id="exitNotes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Opcional" />
          </div>
        </CardContent>
      </Card>

      <Button type="button" size="xl" variant="destructive" className="w-full" onClick={submit} disabled={pending}>
        <LogOut /> {pending ? "Registrando…" : "Registrar salida del vehículo"}
      </Button>
    </div>
  );
}
