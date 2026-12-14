"use client";
import { useState, useTransition } from "react";
import { CornerDownLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { PhotoSet } from "@/components/caseta/photo-set";
import { ResultCard } from "@/components/caseta/result-card";
import { VehicleChecklist, defaultChecklist } from "@/components/caseta/vehicle-checklist";
import { FUEL_LEVELS } from "@/lib/labels";
import { utilityReturnAction } from "../../../vehiculo/actions";

interface Props {
  checkpointId: string;
  trip: {
    id: string;
    vehicle: string;
    responsible: string;
    destination: string;
    departed: string;
    expected: string | null;
    overdue: boolean;
    odometerOut: number;
    fuelOut: string;
  };
  blockedMessage?: string | null;
}

export function UtilityReturnForm({ checkpointId, trip, blockedMessage }: Props) {
  const [pending, start] = useTransition();
  const [odometer, setOdometer] = useState("");
  const [fuel, setFuel] = useState<number | null>(null);
  const [checklist, setChecklist] = useState(defaultChecklist);
  const [photos, setPhotos] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);

  if (done) return <ResultCard tone="success" title={done.message} warnings={done.warnings} links={[{ href: "/caseta", label: "Volver a caseta" }, { href: "/caseta/vehiculo", label: "Vehículos" }]} />;
  if (blockedMessage) return <Alert variant="warning" className="text-base">{blockedMessage}</Alert>;

  const km = odometer ? Number(odometer) - trip.odometerOut : null;
  const submit = () => {
    setErrors({});
    setFormError(null);
    start(async () => {
      const r = await utilityReturnAction({
        checkpointId,
        tripId: trip.id,
        odometerIn: odometer === "" ? undefined : odometer,
        fuelIn: fuel ?? undefined,
        checklist,
        photos,
        notes: notes || null,
      });
      if (!r.ok) {
        setFormError(r.error);
        setErrors(r.fields ?? {});
        return;
      }
      setDone({ message: r.message, warnings: r.warnings });
      window.scrollTo({ top: 0 });
    });
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {formError && <Alert variant="destructive" className="text-base font-semibold">{formError}</Alert>}
      <Card className={trip.overdue ? "border-2 border-destructive" : undefined}>
        <CardContent className="space-y-1 p-4">
          <p className="text-2xl font-bold">{trip.vehicle}</p>
          <p>
            {trip.responsible} · destino: {trip.destination}
          </p>
          <p className="text-sm text-muted-foreground">Salió: {trip.departed}</p>
          <p className="text-sm">
            Salida: {trip.odometerOut.toLocaleString("es-MX")} km · combustible {trip.fuelOut}
            {trip.expected && <span className={trip.overdue ? "font-bold text-destructive" : ""}> · regreso estimado {trip.expected}{trip.overdue ? " (vencido)" : ""}</span>}
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Regreso</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="odometerIn">Kilometraje de regreso</Label>
            <Input id="odometerIn" inputMode="numeric" className="h-14 text-2xl font-bold" value={odometer} onChange={(e) => setOdometer(e.target.value.replace(/\D/g, ""))} autoFocus />
            {km !== null && km >= 0 && <p className="text-sm text-muted-foreground">Recorrido: {km.toLocaleString("es-MX")} km</p>}
            {field(errors, "odometerIn")}
          </div>
          <div className="space-y-2">
            <Label>Combustible</Label>
            <ChoiceButtons label="Combustible de regreso" options={FUEL_LEVELS} value={fuel} onChange={setFuel} columns={5} error={errors.fuelIn} />
          </div>
          <VehicleChecklist value={checklist} onChange={setChecklist} />
          <PhotoSet label="Foto del utilitario" values={photos} onChange={setPhotos} hint="Opcional: tablero o daños" />
          <div className="space-y-2">
            <Label htmlFor="notes">Observaciones</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
        </CardContent>
      </Card>
      <Button type="submit" size="xl" variant="success" className="w-full" disabled={pending}>
        <CornerDownLeft /> {pending ? "Registrando…" : "Registrar regreso"}
      </Button>
    </form>
  );
}

function field(errors: Record<string, string>, key: string) {
  return errors[key] ? <p className="text-sm text-destructive">{errors[key]}</p> : null;
}
