"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import { CustomFieldInputs, customPayload, fieldsFor, type CustomFieldUi, type CustomValues } from "@/components/caseta/custom-fields";
import Link from "next/link";
import { LogIn, Megaphone, Plus, ShieldAlert, Trash2, Truck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CameraCapture } from "@/components/caseta/camera-capture";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { InspectionChecklist, inspectionPayload, newInspection } from "@/components/caseta/inspection-checklist";
import { ResultCard } from "@/components/caseta/result-card";
import { SealList, sealsPayload, type SealDraft } from "@/components/caseta/seal-list";
import { SearchSelect } from "@/components/caseta/search-select";
import { SupervisorAuthCard, emptySupervisor } from "@/components/caseta/supervisor-auth";
import { TRAILER_TYPE } from "@/lib/labels";
import type { CargoFormOptions } from "@/lib/cargo/queries";
import type { CargoEntryResult } from "@/lib/cargo/service";
import type { CallPrefill } from "@/lib/pension/queries";
import { isValidContainerNumber } from "@/lib/vehicles/rules";
import {
  cargoEntryAction,
  cargoPrecheckAction,
  driverLookupAction,
  pensionCallLookupAction,
  shipmentLookupAction,
  tractorLookupAction,
  trailerLookupAction,
} from "../actions";

type Movement = "LOAD" | "UNLOAD" | "EMPTY" | "TRAILER_SWAP" | "YARD_MOVE";
const LICENSE_TYPES = ["A", "B", "C", "D", "E", "F"];

export function CargoEntryForm({
  checkpointId,
  options,
  customFields = [],
  prefill = null,
}: {
  checkpointId: string;
  options: CargoFormOptions;
  customFields?: CustomFieldUi[];
  /** Llamada a andén desde el patio pensión (D-064): datos prellenados; los sellos se capturan a ciegas. */
  prefill?: CallPrefill | null;
}) {
  const p = prefill;
  const [clientId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  // Chofer
  const [license, setLicense] = useState(p?.driver?.licenseNumber ?? "");
  const [driverPersonId, setDriverPersonId] = useState<string | null>(p?.driver?.personId ?? null);
  const [driverName, setDriverName] = useState(p?.driver?.fullName ?? "");
  const [licenseType, setLicenseType] = useState(p?.driver?.licenseType ?? "E");
  const [licenseExpires, setLicenseExpires] = useState(p?.driver?.licenseExpiresAt ?? "");
  const [driverPhoto, setDriverPhoto] = useState<string | null>(null);
  const [previousPhoto, setPreviousPhoto] = useState<string | null>(null);
  const [knownDriver, setKnownDriver] = useState<string | null>(null);
  // Transportista y unidad
  const [carrierId, setCarrierId] = useState<string | null>(p?.carrierId ?? null);
  const [carrierName, setCarrierName] = useState(p && !p.carrierId ? p.carrierName : "");
  // Remolque solo: lo mueve el tracto de yarda, que se captura aquí como cualquier tracto
  const [tractorPlate, setTractorPlate] = useState(p?.tractorPlate ?? "");
  const [tractorPlateState, setTractorPlateState] = useState("");
  const [tractorEconomic, setTractorEconomic] = useState(p?.tractorEconomic ?? "");
  const [hasTrailer, setHasTrailer] = useState(p ? !!p.trailer : true);
  const [trailerEconomic, setTrailerEconomic] = useState(p?.trailer?.economic ?? "");
  const [trailerPlate, setTrailerPlate] = useState(p?.trailer?.plate ?? "");
  const [trailerType, setTrailerType] = useState(p?.trailer?.type ?? options.trailerTypes[0]?.value ?? "DRY_VAN");
  const [container, setContainer] = useState(p?.trailer?.containerNumber ?? "");
  const [trailerNote, setTrailerNote] = useState<string | null>(null);
  // Operación
  const [movementId, setMovementId] = useState<string | null>(p && options.movements.some((m) => m.id === p.movementTypeId) ? p.movementTypeId : null);
  const movement = (options.movements.find((m) => m.id === movementId)?.code ?? null) as Movement | null;
  const [operationId, setOperationId] = useState<string | null>(p && options.operations.some((o) => o.id === p.operationTypeId) ? p.operationTypeId : null);
  const [shipmentCode, setShipmentCode] = useState(p?.shipmentCode ?? "");
  const [shipmentNote, setShipmentNote] = useState<string | null>(null);
  const [customerRef, setCustomerRef] = useState(p?.customerRef ?? "");
  const [bolNumber, setBolNumber] = useState("");
  const [loaded, setLoaded] = useState<boolean | null>(p ? p.loaded : null);
  const [dockId, setDockId] = useState(p?.dockId ?? "");
  const [callHint, setCallHint] = useState<{ id: string; dock: string; priority: string } | null>(null);
  const [seals, setSeals] = useState<SealDraft[]>([]);
  const [inspection, setInspection] = useState(newInspection);
  const [companions, setCompanions] = useState<{ fullName: string; idTypeId: string; idNumber: string }[]>([]);
  const [notes, setNotes] = useState("");
  const [custom, setCustom] = useState<CustomValues>({});

  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [supervisorNeeded, setSupervisorNeeded] = useState<{ reasons: string[]; alertId: string } | null>(null);
  const [sup, setSup] = useState(emptySupervisor);
  const [result, setResult] = useState<CargoEntryResult | null>(null);

  const carrierOptions = useMemo(() => options.carriers.map((c) => ({ id: c.id, label: c.label, detail: c.detail })), [options.carriers]);
  const ineId = options.idTypes.find((t) => t.name === "INE")?.id ?? options.idTypes[0]?.id ?? "";

  const precheck = (over: Partial<{ carrierId: string | null }> = {}) => {
    if (!license && !tractorPlate) return;
    start(async () => {
      const r = await cargoPrecheckAction({
        checkpointId,
        driverPersonId,
        driverName,
        licenseNumber: license,
        licenseExpiresAt: licenseExpires || null,
        carrierId: over.carrierId !== undefined ? over.carrierId : carrierId,
        tractorPlate,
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
        setPreviousPhoto(d.photoUrl);
        setKnownDriver(`Chofer registrado${d.lastTractorEconomic ? ` · último tracto ${d.lastTractorEconomic}` : ""}`);
        if (!tractorPlate && d.lastTractorPlate) setTractorPlate(d.lastTractorPlate);
        if (!tractorEconomic && d.lastTractorEconomic) setTractorEconomic(d.lastTractorEconomic);
      } else {
        setDriverPersonId(null);
        setKnownDriver(null);
        setPreviousPhoto(null);
      }
      const r = await cargoPrecheckAction({ checkpointId, driverPersonId: d?.personId, driverName: driverName || d?.fullName || "", licenseNumber: license, licenseExpiresAt: d?.licenseExpiresAt ?? licenseExpires, carrierId: carrierId ?? d?.carrierId, tractorPlate, trailerPlate: hasTrailer ? trailerPlate : null });
      setWarnings(r.warnings);
      setBlocked(r.blocked);
    });
  };

  const lookupTractor = (term: string) => {
    if (term.trim().length < 3) return;
    start(async () => {
      if (!p) setCallHint(await pensionCallLookupAction(checkpointId, term));
      const t = await tractorLookupAction(term);
      if (t) {
        setTractorPlate((x) => x || t.plate);
        setTractorEconomic((x) => x || t.economic || "");
        setTractorPlateState((x) => x || t.plateState || "");
        if (!carrierId && t.carrierId) setCarrierId(t.carrierId);
      }
      precheck();
    });
  };

  const lookupTrailer = (term: string) => {
    if (term.trim().length < 3) return;
    start(async () => {
      const t = await trailerLookupAction(term);
      if (!t) {
        setTrailerNote(null);
        return;
      }
      setTrailerEconomic((x) => x || t.economic);
      setTrailerPlate((x) => x || t.plate || "");
      setTrailerType(t.type);
      setContainer((x) => x || t.containerNumber || "");
      setTrailerNote(t.inYard ? `Este remolque figura EN PATIO de ${t.inYard}. Verifica antes de continuar.` : "Remolque registrado en el catálogo.");
    });
  };

  const lookupShipment = () => {
    if (!shipmentCode.trim()) return;
    start(async () => {
      const s = await shipmentLookupAction(checkpointId, shipmentCode);
      if (!s) {
        setShipmentNote("Embarque nuevo: se registrará con esta entrada.");
        return;
      }
      if (s.operationTypeId && !operationId) setOperationId(s.operationTypeId);
      if (!customerRef && s.customerRef) setCustomerRef(s.customerRef);
      if (!bolNumber && s.bolNumber) setBolNumber(s.bolNumber);
      setShipmentNote(s.documentedSeals.length ? `Embarque con ${s.documentedSeals.length} sello(s) documentado(s): se validarán contra los que captures.` : "Embarque registrado.");
    });
  };

  const submit = (withSupervisor: boolean) => {
    setFormError(null);
    setErrors({});
    const insp = inspectionPayload(inspection);
    if (!insp) {
      setFormError("Revisa los 17 puntos de la inspección antes de registrar.");
      setErrors({ inspection: "Faltan puntos por revisar." });
      return;
    }
    start(async () => {
      const r = await cargoEntryAction({
        clientId,
        checkpointId,
        driver: { personId: driverPersonId, fullName: driverName, licenseNumber: license, licenseType, licenseExpiresAt: licenseExpires, photo: driverPhoto ?? "" },
        carrierCompanyId: carrierId,
        carrierName: carrierId ? null : carrierName,
        tractorPlate,
        tractorPlateState: tractorPlateState || null,
        tractorEconomic,
        hasTrailer,
        trailer: hasTrailer ? { economic: trailerEconomic, plate: trailerPlate || null, type: trailerType, containerNumber: container || null } : null,
        movementCode: movement ?? undefined,
        movementTypeId: movementId,
        operationTypeId: operationId ?? undefined,
        shipmentCode: shipmentCode || null,
        customerRef: customerRef || null,
        bolNumber: bolNumber || null,
        loadedOnEntry: hasTrailer ? loaded ?? undefined : false,
        seals: hasTrailer ? sealsPayload(seals) : [],
        inspection: insp,
        dockId: dockId || null,
        dockCallId: p?.dockCallId ?? null,
        companions,
        notes: notes || null,
        alertId: supervisorNeeded?.alertId ?? null,
        supervisor: withSupervisor ? sup : null,
        customFields: customPayload(fieldsFor(customFields, movement), custom),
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
    if (result.status === "ok") {
      return (
        <ResultCard
          tone="success"
          title={result.message}
          warnings={result.warnings}
          links={[
            { href: `/caseta/carga/${result.cargoAccessId}`, label: "Ver unidad / andén" },
            { href: "/caseta/carga/entrada", label: "Otra entrada de carga" },
            { href: "/caseta", label: "Volver a caseta" },
          ]}
        />
      );
    }
    if (result.status === "blocked") {
      return <ResultCard tone="warning" title={result.message} reasons={result.reasons} links={[{ href: `/caseta/carga/${result.cargoAccessId}`, label: "Ver unidad" }, { href: "/caseta", label: "Volver a caseta" }]} />;
    }
    if (result.status === "denied") {
      return (
        <ResultCard
          tone="danger"
          title="LA UNIDAD NO INGRESA"
          reasons={result.reasons}
          note="Se generó alerta para el supervisor. Quedó registrado el intento con la inspección y las fotos."
          links={[{ href: "/caseta", label: "Volver a caseta" }]}
        />
      );
    }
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
      {p && (
        <Alert variant={p.priority === "URGENT" ? "destructive" : "warning"} className="text-base" data-testid="pension-call-banner">
          <p className="flex items-center gap-2 font-bold">
            <Megaphone className="!size-5" /> Llamada a {p.dockName} desde patio pensión{p.priority === "URGENT" ? " (URGENTE)" : ""}
          </p>
          <p>Datos prellenados desde el patio pensión: verifícalos contra la unidad. Captura los sellos que veas; se comparan con los registrados en pensión.</p>
          {p.kind === "TRAILER_ONLY" && <p className="font-semibold">Remolque solo: captura el tracto de yarda y a su operador.</p>}
          {p.note && <p>Nota de Embarques: «{p.note}»</p>}
        </Alert>
      )}
      {callHint && (
        <Alert variant="warning" className="text-base" data-testid="pension-call-hint">
          <p className="font-bold">
            Esta unidad viene llamada a {callHint.dock} desde el patio pensión{callHint.priority === "URGENT" ? " (urgente)" : ""}.
          </p>
          <Link href={`/caseta/carga/entrada?llamada=${callHint.id}`} className="font-semibold underline">
            Abrir la entrada prellenada
          </Link>
        </Alert>
      )}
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

      {/* Chofer */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Chofer</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="license">Licencia federal (número)</Label>
              <Input id="license" className="h-12 text-base uppercase" value={license} onChange={(e) => setLicense(e.target.value.toUpperCase())} onBlur={lookupDriver} autoFocus autoComplete="off" />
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
            <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
              {previousPhoto && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previousPhoto} alt="Foto previa del chofer" className="size-16 rounded-md object-cover" />
              )}
              <p className="flex items-center gap-2 text-sm">
                <UserCheck className="size-4 text-success" /> {knownDriver}. Verifica que coincida con la persona.
              </p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="driverName">Nombre completo del chofer</Label>
            <Input id="driverName" className="h-12 text-base" value={driverName} onChange={(e) => setDriverName(e.target.value)} onBlur={() => precheck()} autoComplete="off" />
            {err("driver.fullName")}
          </div>
          <CameraCapture label="Foto del chofer" facing="user" value={driverPhoto} onChange={setDriverPhoto} error={field("driver.photo")} hint="Rostro de frente" />
        </CardContent>
      </Card>

      {/* Unidad */}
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
          <div className="grid gap-4 sm:grid-cols-3">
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
            <div className="space-y-2">
              <Label htmlFor="tractorPlateState">Estado de placas</Label>
              <Input id="tractorPlateState" className="h-12 text-base" value={tractorPlateState} onChange={(e) => setTractorPlateState(e.target.value)} placeholder="Federal (SCT)" />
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
              {trailerNote && <Alert variant={trailerNote.includes("PATIO") ? "warning" : "success"}>{trailerNote}</Alert>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Operación */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Movimiento y embarque</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Tipo de movimiento</Label>
            <ChoiceButtons label="Tipo de movimiento" options={options.movements.map((m) => ({ value: m.id, label: m.name }))} value={movementId} onChange={setMovementId} columns={5} error={field("movementCode")} />
          </div>
          <div className="space-y-2">
            <Label>Tipo de operación</Label>
            <ChoiceButtons label="Tipo de operación" options={options.operations.map((o) => ({ value: o.id, label: o.name }))} value={operationId} onChange={setOperationId} error={field("operationTypeId")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="shipment">ID de embarque</Label>
              <Input id="shipment" className="h-12 text-base uppercase" value={shipmentCode} onChange={(e) => setShipmentCode(e.target.value.toUpperCase())} onBlur={lookupShipment} autoComplete="off" />
              {err("shipmentCode")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="customerRef">Referencia del cliente</Label>
              <Input id="customerRef" className="h-12 text-base" value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} placeholder="Opcional" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="bol">BOL / carta porte</Label>
              <Input id="bol" className="h-12 text-base" value={bolNumber} onChange={(e) => setBolNumber(e.target.value)} placeholder="Opcional" />
            </div>
          </div>
          {shipmentNote && <p className="text-sm text-muted-foreground">{shipmentNote}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            {hasTrailer && (
              <div className="space-y-2">
                <Label>Estado de la unidad a la entrada</Label>
                <ChoiceButtons
                  label="Estado a la entrada"
                  options={[
                    { value: "loaded", label: "Cargada" },
                    { value: "empty", label: "Vacía" },
                  ]}
                  value={loaded === null ? null : loaded ? "loaded" : "empty"}
                  onChange={(v) => setLoaded(v === "loaded")}
                  error={field("loadedOnEntry")}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="dock">Andén asignado</Label>
              <NativeSelect id="dock" className="h-12 text-base" value={dockId} onChange={(e) => setDockId(e.target.value)} disabled={!!p}>
                <option value="">Sin asignar (se asigna después)</option>
                {options.docks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        </CardContent>
      </Card>

      {hasTrailer && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Sellos de seguridad a la entrada</CardTitle>
          </CardHeader>
          <CardContent>
            <SealList label={loaded ? "Captura todos los sellos de la caja" : "Sellos (si trae)"} value={seals} onChange={setSeals} errors={errors} types={options.sealTypes} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Inspección de 17 puntos (CTPAT / OEA)</CardTitle>
        </CardHeader>
        <CardContent>
          <InspectionChecklist value={inspection} onChange={setInspection} errors={errors} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">Acompañantes en cabina</CardTitle>
          <Button type="button" variant="outline" onClick={() => setCompanions((c) => [...c, { fullName: "", idTypeId: ineId, idNumber: "" }])} disabled={companions.length >= 3}>
            <Plus /> Agregar
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {companions.length === 0 && <p className="text-sm text-muted-foreground">Sin acompañantes.</p>}
          {companions.map((c, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <Input className="h-12" placeholder="Nombre completo" aria-label={`Acompañante ${i + 1}: nombre`} value={c.fullName} onChange={(e) => setCompanions((x) => x.map((y, j) => (j === i ? { ...y, fullName: e.target.value } : y)))} />
              <NativeSelect className="h-12" aria-label={`Acompañante ${i + 1}: identificación`} value={c.idTypeId} onChange={(e) => setCompanions((x) => x.map((y, j) => (j === i ? { ...y, idTypeId: e.target.value } : y)))}>
                {options.idTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
              <Input className="h-12 uppercase" placeholder="Número" aria-label={`Acompañante ${i + 1}: número de identificación`} value={c.idNumber} onChange={(e) => setCompanions((x) => x.map((y, j) => (j === i ? { ...y, idNumber: e.target.value } : y)))} />
              <Button type="button" variant="ghost" size="icon" className="h-12 w-12" onClick={() => setCompanions((x) => x.filter((_, j) => j !== i))} aria-label="Quitar acompañante">
                <Trash2 />
              </Button>
              {(field(`companions.${i}.fullName`) ?? field(`companions.${i}.idNumber`)) && <p className="text-sm text-destructive sm:col-span-4">{field(`companions.${i}.fullName`) ?? field(`companions.${i}.idNumber`)}</p>}
            </div>
          ))}
          <div className="space-y-2 pt-2">
            <Label htmlFor="notes">Observaciones e incidencias</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <CustomFieldInputs fields={fieldsFor(customFields, movement)} values={custom} onChange={setCustom} />
        </CardContent>
      </Card>

      {supervisorNeeded ? (
        <SupervisorAuthCard reasons={supervisorNeeded.reasons} value={sup} onChange={setSup} onAuthorize={() => submit(true)} pending={pending} actionLabel="Autorizar y registrar entrada" errors={errors} />
      ) : (
        <Button type="submit" size="xl" variant="success" className="w-full" disabled={pending}>
          <LogIn /> {pending ? "Registrando…" : blocked ? "Registrar intento (acceso negado)" : "Registrar entrada de la unidad"}
        </Button>
      )}
    </form>
  );
}
