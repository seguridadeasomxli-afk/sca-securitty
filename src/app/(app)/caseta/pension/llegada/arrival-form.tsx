"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import { LogIn, ShieldAlert, Truck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CameraCapture } from "@/components/caseta/camera-capture";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { ResultCard } from "@/components/caseta/result-card";
import { SealList, sealsPayload, type SealDraft } from "@/components/caseta/seal-list";
import { SearchSelect } from "@/components/caseta/search-select";
import { SupervisorAuthCard, emptySupervisor } from "@/components/caseta/supervisor-auth";
import type { CargoFormOptions } from "@/lib/cargo/queries";
import type { PensionArrivalResult } from "@/lib/pension/service";
import { isValidContainerNumber } from "@/lib/vehicles/rules";
import {
  pensionArrivalAction,
  pensionDriverLookupAction as driverLookupAction,
  pensionPrecheckAction,
  pensionTractorLookupAction as tractorLookupAction,
  pensionTrailerLookupAction as trailerLookupAction,
} from "../actions";

type Kind = "UNIT_WITH_DRIVER" | "TRAILER_ONLY";
const LICENSE_TYPES = ["A", "B", "C", "D", "E", "F"];

export function PensionArrivalForm({ checkpointId, options, sealsEnabled }: { checkpointId: string; options: CargoFormOptions; sealsEnabled: boolean }) {
  const [clientId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  const [kind, setKind] = useState<Kind>("UNIT_WITH_DRIVER");
  const withDriver = kind === "UNIT_WITH_DRIVER";
  // Operador
  const [license, setLicense] = useState("");
  const [driverPersonId, setDriverPersonId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState("");
  const [licenseType, setLicenseType] = useState("E");
  const [licenseExpires, setLicenseExpires] = useState("");
  const [driverPhoto, setDriverPhoto] = useState<string | null>(null);
  const [knownDriver, setKnownDriver] = useState<string | null>(null);
  // Transportista y unidad
  const [carrierId, setCarrierId] = useState<string | null>(null);
  const [carrierName, setCarrierName] = useState("");
  const [tractorPlate, setTractorPlate] = useState("");
  const [tractorEconomic, setTractorEconomic] = useState("");
  const [hasTrailerChoice, setHasTrailer] = useState(true);
  const hasTrailer = withDriver ? hasTrailerChoice : true;
  const [trailerEconomic, setTrailerEconomic] = useState("");
  const [trailerPlate, setTrailerPlate] = useState("");
  const [trailerType, setTrailerType] = useState(options.trailerTypes[0]?.value ?? "DRY_VAN");
  const [container, setContainer] = useState("");
  // Operación
  const [movementId, setMovementId] = useState<string | null>(null);
  const [operationId, setOperationId] = useState<string | null>(null);
  const [shipmentCode, setShipmentCode] = useState("");
  const [customerRef, setCustomerRef] = useState("");
  const [loaded, setLoaded] = useState<boolean | null>(null);
  const [seals, setSeals] = useState<SealDraft[]>([]);
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");

  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [supervisorNeeded, setSupervisorNeeded] = useState<{ reasons: string[]; alertId: string } | null>(null);
  const [sup, setSup] = useState(emptySupervisor);
  const [result, setResult] = useState<PensionArrivalResult | null>(null);

  const carrierOptions = useMemo(() => options.carriers.map((c) => ({ id: c.id, label: c.label, detail: c.detail })), [options.carriers]);

  const precheck = (over: Partial<{ carrierId: string | null; personId: string | null; name: string }> = {}) => {
    start(async () => {
      const r = await pensionPrecheckAction({
        checkpointId,
        driverPersonId: withDriver ? (over.personId !== undefined ? over.personId : driverPersonId) : null,
        driverName: withDriver ? (over.name ?? driverName) : "",
        licenseNumber: withDriver ? license : "",
        licenseExpiresAt: withDriver ? licenseExpires || null : null,
        carrierId: over.carrierId !== undefined ? over.carrierId : carrierId,
        tractorPlate: withDriver ? tractorPlate : "",
        trailerPlate: hasTrailer ? trailerPlate : null,
      });
      setWarnings(r.warnings);
      setBlocked(r.blocked);
    });
  };

  const lookupDriver = () => {
    if (license.replace(/[^a-z0-9]/gi, "").length < 5) return;
    start(async () => {
      const d = await driverLookupAction(license);
      if (d) {
        setDriverPersonId(d.personId);
        setDriverName((x) => x || d.fullName);
        setLicenseType(d.licenseType);
        setLicenseExpires(d.licenseExpiresAt);
        if (!carrierId && d.carrierId) setCarrierId(d.carrierId);
        setKnownDriver(`Operador registrado${d.lastTractorEconomic ? ` · último tracto ${d.lastTractorEconomic}` : ""}`);
        if (!tractorPlate && d.lastTractorPlate) setTractorPlate(d.lastTractorPlate);
        if (!tractorEconomic && d.lastTractorEconomic) setTractorEconomic(d.lastTractorEconomic);
      } else {
        setDriverPersonId(null);
        setKnownDriver(null);
      }
      precheck({ personId: d?.personId ?? null, name: driverName || d?.fullName || "", carrierId: carrierId ?? d?.carrierId ?? null });
    });
  };

  const lookupTractor = (term: string) => {
    if (term.trim().length < 3) return;
    start(async () => {
      const t = await tractorLookupAction(term);
      if (t) {
        setTractorPlate((x) => x || t.plate);
        setTractorEconomic((x) => x || t.economic || "");
        if (!carrierId && t.carrierId) setCarrierId(t.carrierId);
      }
      precheck();
    });
  };

  const lookupTrailer = (term: string) => {
    if (term.trim().length < 3) return;
    start(async () => {
      const t = await trailerLookupAction(term);
      if (!t) return;
      setTrailerEconomic((x) => x || t.economic);
      setTrailerPlate((x) => x || t.plate || "");
      setTrailerType(t.type);
      setContainer((x) => x || t.containerNumber || "");
    });
  };

  const submit = (withSupervisor: boolean) => {
    setFormError(null);
    setErrors({});
    start(async () => {
      const r = await pensionArrivalAction({
        clientId,
        checkpointId,
        kind,
        driver: withDriver ? { personId: driverPersonId, fullName: driverName, licenseNumber: license, licenseType, licenseExpiresAt: licenseExpires, photo: driverPhoto ?? "" } : null,
        carrierCompanyId: carrierId,
        carrierName: carrierId ? null : carrierName,
        tractorPlate: withDriver ? tractorPlate : null,
        tractorEconomic: withDriver ? tractorEconomic : null,
        hasTrailer,
        trailer: hasTrailer ? { economic: trailerEconomic, plate: trailerPlate || null, type: trailerType, containerNumber: container || null } : null,
        movementTypeId: movementId ?? "",
        operationTypeId: operationId ?? "",
        shipmentCode: shipmentCode || null,
        customerRef: customerRef || null,
        loaded: hasTrailer ? loaded ?? undefined : false,
        seals: hasTrailer ? sealsPayload(seals) : [],
        location: location || null,
        notes: notes || null,
        alertId: supervisorNeeded?.alertId ?? null,
        supervisor: withSupervisor ? sup : null,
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

  if (result?.status === "ok") {
    return (
      <ResultCard
        tone="success"
        title={result.message}
        warnings={result.warnings}
        links={[
          { href: `/caseta/pension/${result.pensionStayId}`, label: "Ver unidad" },
          { href: "/caseta/pension/llegada", label: "Otra llegada" },
          { href: "/caseta/pension", label: "Patio pensión" },
        ]}
      />
    );
  }
  if (result?.status === "denied") {
    return (
      <ResultCard
        tone="danger"
        title="LA UNIDAD NO INGRESA AL PATIO PENSIÓN"
        reasons={result.reasons}
        note="Se generó alerta para el supervisor."
        links={[{ href: "/caseta/pension", label: "Volver a patio pensión" }]}
      />
    );
  }

  const field = (k: string) => errors[k];
  const err = (k: string) => (field(k) ? <p className="text-sm text-destructive">{field(k)}</p> : null);
  const containerType = trailerType.startsWith("CONTAINER");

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

      <ChoiceButtons
        label="Qué llega"
        options={[
          { value: "UNIT_WITH_DRIVER", label: "Unidad con operador" },
          { value: "TRAILER_ONLY", label: "Remolque solo" },
        ]}
        value={kind}
        onChange={(v) => setKind(v as Kind)}
        error={field("kind")}
      />

      {withDriver && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Operador</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="license">Licencia federal (número)</Label>
                <Input id="license" className="h-12 text-base uppercase" value={license} onChange={(e) => setLicense(e.target.value.toUpperCase())} onBlur={lookupDriver} autoComplete="off" />
                {err("driver.licenseNumber")}
              </div>
              <div className="space-y-2">
                <Label htmlFor="licenseType">Tipo</Label>
                <NativeSelect id="licenseType" className="h-12 text-base" value={licenseType} onChange={(e) => setLicenseType(e.target.value)}>
                  {LICENSE_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-2">
                <Label htmlFor="licenseExpires">Vigencia</Label>
                <Input id="licenseExpires" type="date" className="h-12 text-base" value={licenseExpires} onChange={(e) => setLicenseExpires(e.target.value)} onBlur={() => precheck()} />
                {err("driver.licenseExpiresAt")}
              </div>
            </div>
            {knownDriver && (
              <p className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
                <UserCheck className="size-4 text-success" /> {knownDriver}. Verifica que coincida con la persona.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="driverName">Nombre completo del operador</Label>
              <Input id="driverName" className="h-12 text-base" value={driverName} onChange={(e) => setDriverName(e.target.value)} onBlur={() => precheck()} autoComplete="off" />
              {err("driver.fullName")}
            </div>
            <CameraCapture label="Foto del operador" facing="user" value={driverPhoto} onChange={setDriverPhoto} error={field("driver.photo")} hint="Rostro de frente" />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Truck className="size-5" /> Transportista y unidad
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Empresa transportista</Label>
            <SearchSelect
              options={carrierOptions}
              value={carrierId}
              onChange={(id) => {
                setCarrierId(id);
                precheck({ carrierId: id });
              }}
              freeText={carrierName}
              onFreeText={setCarrierName}
              placeholder="Busca la transportista"
              error={field("carrierName")}
            />
          </div>
          {withDriver && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="tractorPlate">Placas del tracto</Label>
                  <Input id="tractorPlate" className="h-12 text-lg font-bold uppercase tracking-wider" value={tractorPlate} onChange={(e) => setTractorPlate(e.target.value.toUpperCase())} onBlur={() => lookupTractor(tractorPlate)} autoComplete="off" />
                  {err("tractorPlate")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tractorEconomic">Económico del tracto</Label>
                  <Input id="tractorEconomic" className="h-12 text-lg font-bold uppercase" value={tractorEconomic} onChange={(e) => setTractorEconomic(e.target.value.toUpperCase())} onBlur={() => !tractorPlate && lookupTractor(tractorEconomic)} autoComplete="off" />
                  {err("tractorEconomic")}
                </div>
              </div>
              <ChoiceButtons
                label="Remolque"
                options={[
                  { value: "yes", label: "Con remolque / contenedor" },
                  { value: "no", label: "Tracto solo" },
                ]}
                value={hasTrailer ? "yes" : "no"}
                onChange={(v) => setHasTrailer(v === "yes")}
                error={field("hasTrailer")}
              />
            </>
          )}
          {hasTrailer && (
            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="trailerEconomic">Económico del remolque</Label>
                  <Input id="trailerEconomic" className="h-12 text-lg font-bold uppercase" value={trailerEconomic} onChange={(e) => setTrailerEconomic(e.target.value.toUpperCase())} onBlur={() => lookupTrailer(trailerEconomic)} autoComplete="off" />
                  {err("trailer.economic")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="trailerPlate">Placas del remolque</Label>
                  <Input id="trailerPlate" className="h-12 text-lg uppercase" value={trailerPlate} onChange={(e) => setTrailerPlate(e.target.value.toUpperCase())} onBlur={() => precheck()} autoComplete="off" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="trailerType">Tipo</Label>
                  <NativeSelect id="trailerType" className="h-12 text-base" value={trailerType} onChange={(e) => setTrailerType(e.target.value)}>
                    {options.trailerTypes.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              {containerType && (
                <div className="space-y-2">
                  <Label htmlFor="container">Número de contenedor</Label>
                  <Input id="container" className="h-12 text-lg uppercase tracking-wider" value={container} onChange={(e) => setContainer(e.target.value.toUpperCase())} placeholder="ABCU1234567" autoComplete="off" />
                  {container.length >= 11 && !isValidContainerNumber(container) && <p className="text-sm text-warning">El dígito verificador no coincide (ISO 6346). Verifica el número.</p>}
                  {err("trailer.containerNumber")}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Movimiento y embarque</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Tipo de movimiento</Label>
            <ChoiceButtons label="Tipo de movimiento" options={options.movements.map((m) => ({ value: m.id, label: m.name }))} value={movementId} onChange={setMovementId} columns={5} error={field("movementTypeId")} />
          </div>
          <div className="space-y-2">
            <Label>Tipo de operación</Label>
            <ChoiceButtons label="Tipo de operación" options={options.operations.map((o) => ({ value: o.id, label: o.name }))} value={operationId} onChange={setOperationId} error={field("operationTypeId")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="shipment">ID de embarque</Label>
              <Input id="shipment" className="h-12 text-base uppercase" value={shipmentCode} onChange={(e) => setShipmentCode(e.target.value.toUpperCase())} placeholder="Opcional" autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="customerRef">Referencia del cliente</Label>
              <Input id="customerRef" className="h-12 text-base" value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} placeholder="Opcional" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="location">Cajón / ubicación</Label>
              <Input id="location" className="h-12 text-base uppercase" value={location} onChange={(e) => setLocation(e.target.value.toUpperCase())} placeholder="Opcional" />
            </div>
          </div>
          {hasTrailer && (
            <div className="space-y-2">
              <Label>Estado de la unidad</Label>
              <ChoiceButtons
                label="Estado a la llegada"
                options={[
                  { value: "loaded", label: "Cargada" },
                  { value: "empty", label: "Vacía" },
                ]}
                value={loaded === null ? null : loaded ? "loaded" : "empty"}
                onChange={(v) => setLoaded(v === "loaded")}
                error={field("loaded")}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {hasTrailer && sealsEnabled && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Sellos de seguridad (con foto)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm text-muted-foreground">Se comparan a ciegas cuando la unidad entre por la caseta de carga.</p>
            <SealList label={loaded ? "Captura todos los sellos de la caja" : "Sellos (si trae)"} value={seals} onChange={setSeals} errors={errors} types={options.sealTypes} />
          </CardContent>
        </Card>
      )}

      <div className="space-y-2">
        <Label htmlFor="notes">Observaciones</Label>
        <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
      </div>

      {supervisorNeeded ? (
        <SupervisorAuthCard reasons={supervisorNeeded.reasons} value={sup} onChange={setSup} onAuthorize={() => submit(true)} pending={pending} actionLabel="Autorizar y registrar llegada" errors={errors} />
      ) : (
        <Button type="submit" size="xl" variant="success" className="w-full" disabled={pending}>
          <LogIn /> {pending ? "Registrando…" : blocked ? "Registrar intento (acceso negado)" : "Registrar llegada al patio pensión"}
        </Button>
      )}
    </form>
  );
}
