"use client";
import { useRef, useState, useTransition } from "react";
import { Loader2, Lock, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChoiceButtons } from "@/components/caseta/choice-buttons";
import { InspectionChecklist, inspectionPayload, newInspection } from "@/components/caseta/inspection-checklist";
import { ResultCard } from "@/components/caseta/result-card";
import { SealList, newSeal, sealsPayload, type SealDraft } from "@/components/caseta/seal-list";
import { SupervisorAuthCard, emptySupervisor } from "@/components/caseta/supervisor-auth";
import { cn } from "@/lib/utils";
import { cargoExitAction } from "../../actions";

type TrailerMode = "same" | "none" | "yard";

interface Props {
  checkpointId: string;
  hasTrailer: boolean;
  unit: {
    id: string;
    title: string;
    subtitle: string;
    entry: string;
    trailer: string | null;
    status: string;
    blockedReason: string | null;
    remoteRelease: string | null;
    dock: string | null;
    expectedSameCount: number;
    defaultLoaded: boolean;
    loadedOnEntry: boolean;
    loadPendingSeals: boolean;
  };
  yard: { id: string; label: string; detail: string; loaded: boolean; sealCount: number; containerNumber: string | null }[];
}

export function CargoExitForm({ checkpointId, hasTrailer, unit, yard }: Props) {
  const topRef = useRef<HTMLDivElement>(null);
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<TrailerMode>(hasTrailer ? "same" : "none");
  const [yardStayId, setYardStayId] = useState<string | null>(null);
  const [dropLocation, setDropLocation] = useState("");
  const [droppedLoaded, setDroppedLoaded] = useState<boolean>(unit.defaultLoaded);
  const [loadedOnExit, setLoadedOnExit] = useState<boolean>(hasTrailer ? unit.defaultLoaded : false);
  const [seals, setSeals] = useState<SealDraft[]>(() => [newSeal(0)]);
  const [inspection, setInspection] = useState(newInspection);
  const [notes, setNotes] = useState("");
  const [sup, setSup] = useState(emptySupervisor);
  const [blocked, setBlocked] = useState<string[] | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const hooked = yard.find((y) => y.id === yardStayId) ?? null;
  const drops = mode !== "same" && hasTrailer;
  const effectiveLoaded = mode === "none" ? false : loadedOnExit;
  const expectedCount = mode === "same" ? unit.expectedSameCount : mode === "yard" ? (hooked?.sealCount ?? 0) : 0;

  const changeMode = (m: TrailerMode) => {
    setMode(m);
    setBlocked(null);
    if (m === "none") setLoadedOnExit(false);
    if (m === "same") setLoadedOnExit(unit.defaultLoaded);
  };
  const pickYard = (id: string) => {
    setYardStayId(id);
    setLoadedOnExit(yard.find((y) => y.id === id)?.loaded ?? false);
  };

  const submit = (withSupervisor: boolean) => {
    setFormError(null);
    setErrors({});
    const insp = effectiveLoaded ? inspectionPayload(inspection) : null;
    if (effectiveLoaded && !insp) {
      setFormError("Revisa los 17 puntos de la inspección de salida.");
      setErrors({ inspection: "Faltan puntos por revisar." });
      return;
    }
    start(async () => {
      const r = await cargoExitAction({
        checkpointId,
        cargoAccessId: unit.id,
        trailerMode: mode,
        yardStayId: mode === "yard" ? yardStayId : null,
        dropLocation: drops ? dropLocation || null : null,
        droppedLoaded: drops ? droppedLoaded : null,
        loadedOnExit: effectiveLoaded,
        seals: mode === "none" ? [] : sealsPayload(seals.filter((s) => s.number.trim() || s.photo)),
        inspection: insp,
        notes: notes || null,
        supervisor: withSupervisor ? sup : null,
      });
      if (!r.ok) {
        setFormError(r.error);
        setErrors(r.fields ?? {});
        topRef.current?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      if (r.result.status === "blocked") {
        setBlocked(r.result.reasons);
        topRef.current?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      setDone(r.result);
      window.scrollTo({ top: 0 });
    });
  };

  if (done) {
    return (
      <ResultCard
        tone="success"
        title={done.message}
        warnings={done.warnings}
        links={[
          { href: "/caseta", label: "Volver a caseta", primary: true },
          { href: "/caseta/patio", label: "Ver patio" },
        ]}
      />
    );
  }

  const err = (k: string) => (errors[k] ? <p className="text-sm text-destructive">{errors[k]}</p> : null);

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <div ref={topRef} />
      <Card>
        <CardContent className="space-y-1 pt-6">
          <p className="text-xl font-bold">{unit.title}</p>
          <p className="text-muted-foreground">{unit.subtitle}</p>
          <p className="text-sm">{unit.entry}</p>
          <p className="text-sm">Remolque de entrada: {unit.trailer ?? "tracto solo"}</p>
          {unit.dock && <p className="text-sm">Andén: {unit.dock}</p>}
        </CardContent>
      </Card>

      {unit.remoteRelease && !blocked && (
        <div role="status" className="rounded-lg border-2 border-success bg-success/10 p-4 text-success">
          <p className="font-bold">Salida liberada a distancia por supervisor</p>
          <p className="text-sm">{unit.remoteRelease}</p>
          <p className="text-sm">Captura sellos e inspección y registra la salida; no se pedirán credenciales.</p>
        </div>
      )}
      {unit.status === "EXIT_BLOCKED" && !unit.remoteRelease && !blocked && (
        <div role="alert" className="flex gap-3 rounded-lg border-2 border-destructive bg-destructive/10 p-4 text-destructive">
          <Lock className="size-6 shrink-0" />
          <div>
            <p className="font-bold">Salida bloqueada</p>
            <p className="text-sm">{unit.blockedReason}</p>
            <p className="text-sm">Captura los sellos e inspección actuales; se pedirá la liberación del supervisor.</p>
          </div>
        </div>
      )}
      {unit.loadPendingSeals && mode === "same" && (
        <p role="alert" className="rounded-md border border-warning bg-warning/10 p-3 text-sm">
          Esta carga no tiene liberación de andén con sellos colocados. Si sale cargada, la salida quedará bloqueada.
        </p>
      )}
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 font-medium text-destructive">
          {formError}
        </p>
      )}

      {blocked ? (
        <>
          <div role="alert" className="rounded-lg border-2 border-destructive bg-destructive/10 p-4 text-destructive">
            <p className="flex items-center gap-2 text-lg font-bold">
              <Lock className="size-5" /> SALIDA BLOQUEADA
            </p>
            <p className="text-sm">Se generó una alerta crítica. La unidad no puede salir sin liberación de supervisor.</p>
          </div>
          <SupervisorAuthCard
            title="Liberación de supervisor (sellos / inspección)"
            reasons={blocked}
            value={sup}
            onChange={setSup}
            onAuthorize={() => submit(true)}
            pending={pending}
            actionLabel="Liberar y registrar salida"
            errors={errors}
            cancelHref={`/caseta/carga/${unit.id}`}
            cancelLabel="Mantener bloqueada"
            note="El supervisor debe tener permiso de liberación de sellos. Queda registrado en la bitácora de auditoría."
          />
        </>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Remolque con el que sale</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ChoiceButtons<TrailerMode>
                label="Modalidad"
                value={mode}
                onChange={changeMode}
                options={[
                  ...(hasTrailer ? [{ value: "same" as const, label: "Con el mismo remolque" }] : []),
                  { value: "none", label: hasTrailer ? "Deja remolque y sale solo" : "Sale sin remolque" },
                  { value: "yard", label: hasTrailer ? "Deja remolque y engancha otro" : "Engancha remolque del patio" },
                ]}
              />
              {mode === "yard" && (
                <div className="space-y-2">
                  <Label>Remolque del patio</Label>
                  {yard.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No hay remolques en patio.</p>
                  ) : (
                    <ul className="max-h-80 space-y-2 overflow-y-auto">
                      {yard.map((y) => (
                        <li key={y.id}>
                          <button
                            type="button"
                            onClick={() => pickYard(y.id)}
                            className={cn("w-full rounded-md border-2 p-3 text-left", yardStayId === y.id ? "border-primary bg-primary/10" : "hover:border-primary/50")}
                          >
                            <span className="block font-semibold">{y.label}</span>
                            <span className="text-sm text-muted-foreground">{y.detail}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {err("yardStayId")}
                </div>
              )}
              {drops && (
                <div className="grid gap-4 rounded-md border p-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="dropLocation">Cajón donde queda el remolque {unit.trailer}</Label>
                    <Input id="dropLocation" value={dropLocation} onChange={(e) => setDropLocation(e.target.value)} placeholder="Ej. P-12" className="h-12" />
                  </div>
                  <ChoiceButtons<string>
                    label="El remolque queda"
                    value={droppedLoaded ? "1" : "0"}
                    onChange={(v) => setDroppedLoaded(v === "1")}
                    options={[
                      { value: "1", label: "Cargado" },
                      { value: "0", label: "Vacío" },
                    ]}
                  />
                </div>
              )}
              {mode !== "none" && (
                <ChoiceButtons<string>
                  label="La unidad sale"
                  value={loadedOnExit ? "1" : "0"}
                  onChange={(v) => setLoadedOnExit(v === "1")}
                  options={[
                    { value: "1", label: "Cargada" },
                    { value: "0", label: "Vacía" },
                  ]}
                  error={errors.loadedOnExit}
                />
              )}
            </CardContent>
          </Card>

          {mode !== "none" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Sellos de salida</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {expectedCount > 0
                    ? `Hay ${expectedCount} sello(s) registrado(s) para esta caja. Lee cada número directamente del sello y fotografíalo.`
                    : effectiveLoaded
                      ? "Lee cada número directamente del sello y fotografíalo."
                      : "Si la caja vacía trae sellos, captúralos; si no, deja la lista vacía."}
                </p>
                <SealList label="Sellos que trae la caja" value={seals} onChange={setSeals} errors={errors} />
                {!effectiveLoaded && seals.length > 0 && (
                  <Button type="button" variant="ghost" onClick={() => setSeals([])}>
                    Sin sellos
                  </Button>
                )}
              </CardContent>
            </Card>
          )}

          {effectiveLoaded && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Inspección de salida (17 puntos)</CardTitle>
              </CardHeader>
              <CardContent>
                <InspectionChecklist value={inspection} onChange={setInspection} errors={errors} />
              </CardContent>
            </Card>
          )}

          <div className="space-y-1">
            <Label htmlFor="notes">Observaciones</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </div>

          <Button type="submit" size="lg" className="h-16 w-full text-lg" disabled={pending || (mode === "yard" && !yardStayId)}>
            {pending ? <Loader2 className="animate-spin" /> : <LogOut />} Registrar salida
          </Button>
        </>
      )}
    </form>
  );
}
