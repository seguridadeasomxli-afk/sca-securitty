"use client";
import { useCallback, useRef, useState, useTransition } from "react";
import { CustomFieldInputs, customPayload, fieldsFor, type CustomFieldUi, type CustomValues } from "@/components/caseta/custom-fields";
import { Car, LogIn, Plus, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { PersonPicker, type PersonPickValue } from "@/components/caseta/person-picker";
import { PhotoSet } from "@/components/caseta/photo-set";
import { ResultCard } from "@/components/caseta/result-card";
import { SupervisorAuthCard, emptySupervisor } from "@/components/caseta/supervisor-auth";
import { VehicleChecklist, defaultChecklist } from "@/components/caseta/vehicle-checklist";
import { VEHICLE_CATEGORY } from "@/lib/labels";
import type { VehicleEntryResult } from "@/lib/vehicles/service";
import { plateCheckAction, resolveEmployeeAction, searchInsideAction, vehicleEntryAction } from "../actions";

type Category = "EMPLOYEE" | "VISITOR" | "SUPPLIER" | "CONTRACTOR";
const CATEGORIES: Category[] = ["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR"];
const VEHICLE_TYPES = ["Sedán", "Hatchback", "SUV", "Pickup", "Van", "Camioneta de carga ligera", "Motocicleta", "Otro"];

export interface VehiclePrefill {
  plate?: string;
  category?: Category;
  driver?: PersonPickValue | null;
}

export function VehicleEntryForm({ checkpointId, prefill, categories = CATEGORIES, customFields = [] }: { checkpointId: string; prefill: VehiclePrefill; categories?: Category[]; customFields?: CustomFieldUi[] }) {
  const [clientId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  const initial = prefill.category ?? (prefill.driver?.kind === "record" ? "VISITOR" : "EMPLOYEE");
  const [category, setCategory] = useState<Category>(categories.includes(initial) ? initial : (categories[0] ?? initial));
  const [plate, setPlate] = useState(prefill.plate ?? "");
  const [plateState, setPlateState] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [vehicleType, setVehicleType] = useState("");
  const [driver, setDriver] = useState<PersonPickValue | null>(prefill.driver ?? null);
  const [occupants, setOccupants] = useState<(PersonPickValue | null)[]>([]);
  const [checklist, setChecklist] = useState(defaultChecklist);
  const [photos, setPhotos] = useState<string[]>([]);
  const [parkingSpot, setParkingSpot] = useState("");
  const [notes, setNotes] = useState("");
  const [custom, setCustom] = useState<CustomValues>({});

  const [known, setKnown] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [inside, setInside] = useState<string | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [supervisorNeeded, setSupervisorNeeded] = useState<{ reasons: string[]; alertId: string } | null>(null);
  const [sup, setSup] = useState(emptySupervisor);
  const [result, setResult] = useState<VehicleEntryResult | null>(null);

  const searchInside = useCallback((q: string) => searchInsideAction(checkpointId, q), [checkpointId]);

  const checkPlate = () => {
    if (plate.replace(/[^a-z0-9]/gi, "").length < 4) return;
    start(async () => {
      const r = await plateCheckAction(checkpointId, plate);
      if (!r.ok) return;
      setWarnings(r.warnings);
      setBlocked(r.blocked);
      setInside(r.insideSince);
      const v = r.vehicle;
      if (!v) {
        setKnown(null);
        return;
      }
      setKnown(`Vehículo conocido${v.owner ? ` · ${v.owner}` : ""}${v.lastDriver ? ` · último conductor: ${v.lastDriver}` : ""}`);
      setMake((x) => x || v.make || "");
      setModel((x) => x || v.model || "");
      setColor((x) => x || v.color || "");
      setPlateState((x) => x || v.plateState || "");
      setVehicleType((x) => x || v.vehicleType || "");
      if (v.category && (categories as string[]).includes(v.category)) setCategory(v.category as Category);
      if (v.ownerEmployee && !driver) setDriver({ kind: "employee", value: v.ownerEmployee.number, label: `${v.ownerEmployee.name} (${v.ownerEmployee.number})` });
    });
  };

  const submit = (withSupervisor: boolean) => {
    setFormError(null);
    setErrors({});
    start(async () => {
      const strip = (p: PersonPickValue | null) => (p ? { kind: p.kind, value: p.value, label: p.label } : null);
      const r = await vehicleEntryAction({
        clientId,
        checkpointId,
        category,
        plate,
        plateState: plateState || null,
        make,
        model: model || null,
        color,
        vehicleType: vehicleType || null,
        driver: strip(driver),
        occupants: occupants.filter(Boolean).map(strip),
        checklist,
        photos,
        parkingSpot: parkingSpot || null,
        notes: notes || null,
        alertId: supervisorNeeded?.alertId ?? null,
        supervisor: withSupervisor ? sup : null,
        customFields: customPayload(fieldsFor(customFields, category), custom),
      });
      if (!r.ok) {
        setFormError(r.error);
        setErrors(r.fields ?? {});
        topRef.current?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      if (r.result.status === "needs_supervisor") {
        setSupervisorNeeded({ reasons: r.result.reasons, alertId: r.result.alertId });
        return;
      }
      setResult(r.result);
      window.scrollTo({ top: 0 });
    });
  };

  if (result) {
    return result.status === "ok" ? (
      <ResultCard
        tone="success"
        title={result.message}
        warnings={result.warnings}
        links={[
          { href: "/caseta/vehiculo/entrada", label: "Otra entrada de vehículo" },
          { href: "/caseta", label: "Volver a caseta" },
        ]}
      />
    ) : result.status === "denied" ? (
      <ResultCard
        tone="danger"
        title="ACCESO NEGADO AL VEHÍCULO"
        reasons={result.reasons}
        note="Se generó una alerta crítica para el supervisor. No permitas el ingreso."
        links={[{ href: "/caseta", label: "Volver a caseta" }]}
      />
    ) : null;
  }

  const field = (k: string) => errors[k];

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <div ref={topRef} />
      {formError && <Alert variant="destructive" className="text-base font-semibold">{formError}</Alert>}

      <ChoiceButtons
        label="Categoría del vehículo"
        options={categories.map((c) => ({ value: c, label: VEHICLE_CATEGORY[c]! }))}
        value={category}
        onChange={setCategory}
        error={field("category")}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Car className="size-5" /> Vehículo
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <div className="space-y-2">
              <Label htmlFor="plate">Placas</Label>
              <Input
                id="plate"
                className="h-14 text-2xl font-bold uppercase tracking-widest"
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                onBlur={checkPlate}
                autoFocus={!prefill.plate}
                autoComplete="off"
              />
              {field("plate") && <p className="text-sm text-destructive">{field("plate")}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="plateState">Estado de las placas</Label>
              <Input id="plateState" className="h-14 text-base" value={plateState} onChange={(e) => setPlateState(e.target.value)} placeholder="Ej. Baja California" />
            </div>
          </div>
          {known && <Alert variant="success">{known}. Verifica que los datos coincidan.</Alert>}
          {inside && <Alert variant="destructive">{inside} Registra primero su salida.</Alert>}
          {warnings.length > 0 && (
            <Alert variant={blocked ? "destructive" : "warning"} className="space-y-1 text-base">
              <p className="flex items-center gap-2 font-bold">
                <ShieldAlert className="!size-5" /> {blocked ? "No permitas el ingreso" : "Requiere autorización de supervisor"}
              </p>
              {warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="make">Marca</Label>
              <Input id="make" className="h-12 text-base" value={make} onChange={(e) => setMake(e.target.value)} />
              {field("make") && <p className="text-sm text-destructive">{field("make")}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="model">Modelo</Label>
              <Input id="model" className="h-12 text-base" value={model} onChange={(e) => setModel(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="color">Color</Label>
              <Input id="color" className="h-12 text-base" value={color} onChange={(e) => setColor(e.target.value)} />
              {field("color") && <p className="text-sm text-destructive">{field("color")}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="vehicleType">Tipo</Label>
              <NativeSelect id="vehicleType" className="h-12 text-base" value={vehicleType} onChange={(e) => setVehicleType(e.target.value)}>
                <option value="">—</option>
                {VEHICLE_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </NativeSelect>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">Conductor y acompañantes</CardTitle>
          <Button type="button" variant="outline" onClick={() => setOccupants((o) => [...o, null])} disabled={occupants.length >= 8}>
            <Plus /> Acompañante
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <PersonPicker label="Conductor" value={driver} onChange={setDriver} searchInside={searchInside} resolveEmployee={resolveEmployeeAction} error={field("driver")} />
          {occupants.map((o, i) => (
            <PersonPicker
              key={i}
              label={`Acompañante ${i + 1}`}
              value={o}
              onChange={(v) => setOccupants((x) => (v ? x.map((y, j) => (j === i ? v : y)) : x.filter((_, j) => j !== i)))}
              searchInside={searchInside}
              resolveEmployee={resolveEmployeeAction}
            />
          ))}
          {field("occupants") && <p className="text-sm text-destructive">{field("occupants")}</p>}
          <p className="text-sm text-muted-foreground">
            Visitantes, proveedores y contratistas se registran primero como personas (gafete, foto y firma); aquí solo se eligen. Los empleados registran su entrada junto con el vehículo.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Revisión visual y fotos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <VehicleChecklist value={checklist} onChange={setChecklist} />
          <PhotoSet label="Foto del vehículo" values={photos} onChange={setPhotos} error={field("photos")} hint={category === "EMPLOYEE" ? "Opcional para empleados" : "Al menos una foto"} />
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-2">
              <Label htmlFor="parking">Cajón / zona de estacionamiento</Label>
              <Input id="parking" className="h-12 text-base" value={parkingSpot} onChange={(e) => setParkingSpot(e.target.value)} placeholder="Opcional" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Observaciones</Label>
              <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
            </div>
          </div>
          <CustomFieldInputs fields={fieldsFor(customFields, category)} values={custom} onChange={setCustom} />
        </CardContent>
      </Card>

      {supervisorNeeded ? (
        <SupervisorAuthCard
          reasons={supervisorNeeded.reasons}
          value={sup}
          onChange={setSup}
          onAuthorize={() => submit(true)}
          pending={pending}
          actionLabel="Autorizar y registrar entrada"
          errors={errors}
        />
      ) : (
        <Button type="submit" size="xl" variant="success" className="w-full" disabled={pending}>
          <LogIn /> {pending ? "Registrando…" : blocked ? "Registrar intento (acceso negado)" : "Registrar entrada del vehículo"}
        </Button>
      )}
    </form>
  );
}
