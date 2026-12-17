"use client";
import { useMemo, useState, useTransition } from "react";
import { CustomFieldInputs, customPayload, fieldsFor, type CustomFieldUi, type CustomValues } from "@/components/caseta/custom-fields";
import { CornerUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { PhotoSet } from "@/components/caseta/photo-set";
import { ResultCard } from "@/components/caseta/result-card";
import { SearchSelect } from "@/components/caseta/search-select";
import { VehicleChecklist, defaultChecklist } from "@/components/caseta/vehicle-checklist";
import { FUEL_LEVELS } from "@/lib/labels";
import { utilityDepartureAction } from "../../vehiculo/actions";

interface Props {
  checkpointId: string;
  vehicles: { id: string; label: string; detail: string; out: boolean; responsibleNumber: string | null }[];
  odometers: Record<string, number | null>;
  initialVehicleId?: string | null;
  customFields?: CustomFieldUi[];
}

export function UtilityDepartureForm({ checkpointId, vehicles, odometers, initialVehicleId = null, customFields = [] }: Props) {
  const [clientId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const [vehicleId, setVehicleId] = useState<string | null>(initialVehicleId);
  const [responsible, setResponsible] = useState("");
  const [destination, setDestination] = useState("");
  const [authorizedBy, setAuthorizedBy] = useState("");
  const [expectedReturn, setExpectedReturn] = useState("");
  const [odometer, setOdometer] = useState("");
  const [fuel, setFuel] = useState<number | null>(null);
  const [checklist, setChecklist] = useState(defaultChecklist);
  const [photos, setPhotos] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [custom, setCustom] = useState<CustomValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);

  const options = useMemo(() => vehicles.filter((v) => !v.out).map((v) => ({ id: v.id, label: v.label, detail: v.detail })), [vehicles]);
  const last = vehicleId ? odometers[vehicleId] : null;

  if (done) {
    return <ResultCard tone="success" title={done.message} warnings={done.warnings} links={[{ href: "/caseta", label: "Volver a caseta" }, { href: "/caseta/vehiculo", label: "Vehículos" }]} />;
  }

  const submit = () => {
    setErrors({});
    setFormError(null);
    start(async () => {
      const r = await utilityDepartureAction({
        clientId,
        checkpointId,
        vehicleId: vehicleId ?? "",
        responsibleCode: responsible,
        destination,
        authorizedBy,
        expectedReturn,
        odometerOut: odometer === "" ? undefined : odometer,
        fuelOut: fuel ?? undefined,
        checklist,
        photos,
        notes: notes || null,
        customFields: customPayload(fieldsFor(customFields), custom),
      });
      if (!r.ok) {
        setFormError(r.error);
        setErrors(r.fields ?? {});
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setDone({ message: r.message, warnings: r.warnings });
      window.scrollTo({ top: 0 });
    });
  };
  const field = (k: string) => errors[k];

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {formError && <Alert variant="destructive" className="text-base font-semibold">{formError}</Alert>}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Utilitario y responsable</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label>Utilitario</Label>
            <SearchSelect
              options={options}
              value={vehicleId}
              onChange={(id) => {
                setVehicleId(id);
                const v = vehicles.find((x) => x.id === id);
                if (v?.responsibleNumber && !responsible) setResponsible(v.responsibleNumber);
              }}
              placeholder="Económico o placas"
              error={field("vehicleId")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="responsible">Responsable (gafete o nº de empleado)</Label>
            <Input id="responsible" className="h-12 text-base uppercase" value={responsible} onChange={(e) => setResponsible(e.target.value)} autoComplete="off" />
            {field("responsibleCode") && <p className="text-sm text-destructive">{field("responsibleCode")}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="authorizedBy">Autoriza la salida</Label>
            <Input id="authorizedBy" className="h-12 text-base" value={authorizedBy} onChange={(e) => setAuthorizedBy(e.target.value)} />
            {field("authorizedBy") && <p className="text-sm text-destructive">{field("authorizedBy")}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="destination">Destino</Label>
            <Input id="destination" className="h-12 text-base" value={destination} onChange={(e) => setDestination(e.target.value)} />
            {field("destination") && <p className="text-sm text-destructive">{field("destination")}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="expectedReturn">Hora estimada de regreso</Label>
            <Input id="expectedReturn" type="time" className="h-12 text-base" value={expectedReturn} onChange={(e) => setExpectedReturn(e.target.value)} />
            {field("expectedReturn") && <p className="text-sm text-destructive">{field("expectedReturn")}</p>}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Kilometraje, combustible y revisión</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="odometer">Kilometraje de salida</Label>
            <Input id="odometer" inputMode="numeric" className="h-14 text-2xl font-bold" value={odometer} onChange={(e) => setOdometer(e.target.value.replace(/\D/g, ""))} />
            {last !== null && last !== undefined && <p className="text-sm text-muted-foreground">Último regreso registrado: {last.toLocaleString("es-MX")} km</p>}
            {field("odometerOut") && <p className="text-sm text-destructive">{field("odometerOut")}</p>}
          </div>
          <div className="space-y-2">
            <Label>Combustible</Label>
            <ChoiceButtons label="Combustible de salida" options={FUEL_LEVELS} value={fuel} onChange={setFuel} columns={5} error={field("fuelOut")} />
          </div>
          <VehicleChecklist value={checklist} onChange={setChecklist} />
          <PhotoSet label="Foto del utilitario" values={photos} onChange={setPhotos} hint="Opcional: tablero o daños" />
          <div className="space-y-2">
            <Label htmlFor="notes">Observaciones</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <CustomFieldInputs fields={customFields} values={custom} onChange={setCustom} />
        </CardContent>
      </Card>

      <Button type="submit" size="xl" className="w-full" disabled={pending}>
        <CornerUpRight /> {pending ? "Registrando…" : "Registrar salida del utilitario"}
      </Button>
    </form>
  );
}
