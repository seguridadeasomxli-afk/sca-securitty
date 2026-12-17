"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarCheck, Car, CheckCircle2, LogIn, Plus, ShieldAlert, ShieldCheck, Trash2, UserCheck, XCircle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CameraCapture } from "@/components/caseta/camera-capture";
import { SignaturePad } from "@/components/caseta/signature-pad";
import { SearchSelect } from "@/components/caseta/search-select";
import { cn } from "@/lib/utils";
import { PERSON_TYPE, ZONE_TYPE } from "@/lib/labels";
import type { EntryFormOptions } from "@/lib/access/queries";
import type { EntryResult } from "@/lib/access/service";
import { useRunOrQueue } from "@/components/app/offline";
import { CustomFieldInputs, customPayload, fieldsFor, type CustomFieldUi, type CustomValues } from "@/components/caseta/custom-fields";
import { isNetworkError } from "@/lib/offline/queue";
import { externalEntryAction, lookupPersonAction } from "../../actions";

type ExternalType = "VISITOR" | "CONTRACTOR" | "SUPPLIER";
const TYPES: ExternalType[] = ["VISITOR", "CONTRACTOR", "SUPPLIER"];
const BADGE_TYPES: Record<ExternalType, string[]> = {
  VISITOR: ["VISITOR", "TEMPORARY"],
  CONTRACTOR: ["CONTRACTOR", "TEMPORARY"],
  SUPPLIER: ["SUPPLIER", "TEMPORARY"],
};

export interface Prefill {
  personType?: ExternalType;
  visitId?: string;
  visitLabel?: string;
  personId?: string;
  fullName?: string;
  idTypeId?: string;
  idNumber?: string;
  companyId?: string | null;
  companyName?: string | null;
  hostEmployeeId?: string;
  reasonId?: string | null;
  previousPhotoUrl?: string | null;
}

interface Props {
  checkpointId: string;
  siteName: string;
  options: EntryFormOptions;
  prefill: Prefill;
  privacyNotice: string;
  /** Tipos de persona activos en la caseta (configuración de módulos). */
  types?: ExternalType[];
  /** Módulo de gafetes activo: si no, la entrada no pide gafete. */
  badgesOn?: boolean;
  /** Campos personalizados activos en la caseta (C7). */
  customFields?: CustomFieldUi[];
}

export function ExternalEntryForm({ checkpointId, siteName, options, prefill, privacyNotice, types = [...TYPES], badgesOn = true, customFields = [] }: Props) {
  const router = useRouter();
  const [clientId] = useState(() => crypto.randomUUID());
  const [pending, start] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  const [personType, setPersonType] = useState<ExternalType>(prefill.personType && types.includes(prefill.personType) ? prefill.personType : (types[0] ?? "VISITOR"));
  const [personId, setPersonId] = useState<string | null>(prefill.personId ?? null);
  const [idTypeId, setIdTypeId] = useState(prefill.idTypeId ?? options.idTypes.find((t) => t.name === "INE")?.id ?? "");
  const [idNumber, setIdNumber] = useState(prefill.idNumber ?? "");
  const [fullName, setFullName] = useState(prefill.fullName ?? "");
  const [companyId, setCompanyId] = useState<string | null>(prefill.companyId ?? null);
  const [companyName, setCompanyName] = useState(prefill.companyId ? "" : (prefill.companyName ?? ""));
  const [hostId, setHostId] = useState<string | null>(prefill.hostEmployeeId ?? null);
  const [reasonId, setReasonId] = useState(prefill.reasonId ?? "");
  const [reasonText, setReasonText] = useState("");
  const [authorizedBy, setAuthorizedBy] = useState("");
  const [badgeId, setBadgeId] = useState("");
  const [items, setItems] = useState<{ description: string; serialNumber: string }[]>([]);
  const [notes, setNotes] = useState("");
  const [custom, setCustom] = useState<CustomValues>({});
  const [personPhoto, setPersonPhoto] = useState<string | null>(null);
  const [idPhoto, setIdPhoto] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState(false);

  const [previousPhoto, setPreviousPhoto] = useState<string | null>(prefill.previousPhotoUrl ?? null);
  const [known, setKnown] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [supervisorNeeded, setSupervisorNeeded] = useState<{ reasons: string[]; alertId: string } | null>(null);
  const [sup, setSup] = useState({ username: "", password: "", totp: "", justification: "" });
  const [result, setResult] = useState<EntryResult | null>(null);
  const [queuedMsg, setQueuedMsg] = useState<string | null>(null);
  const runOrQueue = useRunOrQueue();

  const badges = useMemo(() => options.badges.filter((b) => BADGE_TYPES[personType].includes(b.type)), [options.badges, personType]);
  const badge = options.badges.find((b) => b.id === badgeId);
  const hostOptions = useMemo(() => options.hosts.map((h) => ({ id: h.id, label: h.name, detail: h.detail })), [options.hosts]);
  const companyOptions = useMemo(() => options.companies.map((c) => ({ id: c.id, label: c.legalName, detail: c.rfc })), [options.companies]);

  const lookup = () => {
    if (!idTypeId || idNumber.trim().length < 3) return;
    start(async () => {
      let r: Awaited<ReturnType<typeof lookupPersonAction>>;
      try {
        if (!navigator.onLine) throw new TypeError("offline");
        r = await lookupPersonAction({ checkpointId, personType, idTypeId, idNumber, fullName, companyId });
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        setWarnings(["Sin conexión: la lista restringida y los documentos se revisarán al sincronizar; si hay coincidencia se alertará al supervisor."]);
        return;
      }
      if (!r.ok) return;
      setWarnings(r.warnings);
      setBlocked(r.blocked);
      if (r.person) {
        setPersonId(r.person.personId);
        setKnown(r.person.lastVisitAt ? `Visitante recurrente · última visita ${new Date(r.person.lastVisitAt).toLocaleDateString("es-MX")}` : "Persona registrada en el catálogo");
        if (!fullName) setFullName(r.person.fullName);
        if (!companyId && !companyName) {
          setCompanyId(r.person.companyId);
          if (!r.person.companyId && r.person.companyName) setCompanyName(r.person.companyName);
        }
        if (!hostId && r.person.lastHostId && options.hosts.some((h) => h.id === r.person!.lastHostId)) setHostId(r.person.lastHostId);
        if (!reasonId && r.person.lastReasonId) setReasonId(r.person.lastReasonId);
        setPreviousPhoto(r.person.photoUrl);
      } else {
        setPersonId(prefill.personId ?? null);
        setKnown(null);
      }
    });
  };

  const submit = (withSupervisor: boolean) => {
    setFormError(null);
    setErrors({});
    start(async () => {
      const payload = {
        clientId,
        checkpointId,
        personType,
        visitId: prefill.visitId ?? null,
        personId,
        fullName,
        idTypeId,
        idNumber,
        companyId,
        companyName: companyId ? null : companyName,
        hostEmployeeId: hostId ?? "",
        reasonId: reasonId || null,
        reasonText: reasonText || null,
        authorizedBy,
        badgeId: badgesOn ? badgeId : null,
        items: items.filter((i) => i.description.trim()),
        notes: notes || null,
        personPhoto: personPhoto ?? "",
        idPhoto: idPhoto ?? "",
        signature: signature ?? "",
        privacyAccepted: privacy,
        alertId: supervisorNeeded?.alertId ?? null,
        supervisor: withSupervisor ? sup : null,
        customFields: customPayload(fieldsFor(customFields, personType), custom),
      };
      const out = await runOrQueue({ kind: "externalEntry", clientId, summary: `Entrada de ${fullName || "persona"}`, payload }, () => externalEntryAction(payload));
      if (out.queued && out.failed) {
        setFormError(out.message);
        topRef.current?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      if (out.queued) {
        setQueuedMsg(out.message);
        window.scrollTo({ top: 0 });
        return;
      }
      const r = out.result;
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
      router.refresh();
    });
  };

  if (queuedMsg) {
    return (
      <Card className="border-2 border-warning">
        <CardContent className="space-y-4 p-8 text-center" data-testid="queued">
          <CheckCircle2 className="mx-auto size-16 text-warning" />
          <p className="text-2xl font-bold">Entrada guardada sin conexión</p>
          <Alert variant="warning">{queuedMsg}</Alert>
          <p className="text-sm text-muted-foreground">Entrega el gafete seleccionado. El registro aparecerá en «Dentro ahora» al sincronizar.</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <a href="/caseta/entrada/externo" className={buttonVariants({ size: "lg" })}>
              Nueva entrada
            </a>
            <a href="/caseta" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Volver a caseta
            </a>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (result) {
    const ok = result.status === "ok";
    return (
      <Card className={cn("border-2", ok ? "border-success" : "border-destructive")}>
        <CardContent className="space-y-4 p-8 text-center">
          {ok ? <CheckCircle2 className="mx-auto size-16 text-success" /> : <XCircle className="mx-auto size-16 text-destructive" />}
          <p className="text-2xl font-bold">{ok ? result.message : "ACCESO NEGADO"}</p>
          {result.status === "ok" && result.warnings.map((w) => <Alert key={w} variant="warning">{w}</Alert>)}
          {result.status === "denied" && (
            <div className="space-y-2">
              {result.reasons.map((w) => <Alert key={w} variant="destructive">{w}</Alert>)}
              <p className="text-sm text-muted-foreground">Se generó una alerta crítica para el supervisor. No permitas el ingreso.</p>
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link href="/caseta/entrada" className={buttonVariants({ size: "lg" })}>
              Nueva entrada
            </Link>
            {result.status === "ok" && (
              <Link href={`/caseta/vehiculo/entrada?registro=${result.recordId}`} className={buttonVariants({ size: "lg", variant: "outline" })}>
                <Car /> Registrar su vehículo
              </Link>
            )}
            <Link href="/caseta" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Volver a caseta
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const field = (key: string) => errors[key];

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <div ref={topRef} />
      {prefill.visitLabel && (
        <Alert variant="success" className="flex items-center gap-2 text-base">
          <CalendarCheck className="!size-5" /> Cita pre-registrada: {prefill.visitLabel}
        </Alert>
      )}
      {formError && <Alert variant="destructive" className="text-base font-semibold">{formError}</Alert>}

      {/* Tipo */}
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de persona">
        {TYPES.filter((t) => types.includes(t)).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={personType === t}
            onClick={() => {
              setPersonType(t);
              setBadgeId("");
            }}
            className={cn(
              "h-14 rounded-lg border-2 text-base font-semibold transition-colors",
              personType === t ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:border-primary",
            )}
          >
            {PERSON_TYPE[t]}
          </button>
        ))}
      </div>

      {/* Identificación y persona */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Identificación</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
            <div className="space-y-2">
              <Label htmlFor="idType">Tipo de identificación</Label>
              <NativeSelect id="idType" className="h-12 text-base" value={idTypeId} onChange={(e) => setIdTypeId(e.target.value)}>
                <option value="">Selecciona…</option>
                {options.idTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
              {field("idTypeId") && <p className="text-sm text-destructive">{field("idTypeId")}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="idNumber">Número de identificación</Label>
              <Input id="idNumber" className="h-12 text-base uppercase" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} onBlur={lookup} autoComplete="off" />
              {field("idNumber") && <p className="text-sm text-destructive">{field("idNumber")}</p>}
            </div>
          </div>

          {known && (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
              {previousPhoto && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previousPhoto} alt="Foto previa" className="size-16 rounded-md object-cover" />
              )}
              <p className="flex items-center gap-2 text-sm">
                <UserCheck className="size-4 text-success" /> {known}. Se completaron sus datos; verifica que coincidan.
              </p>
            </div>
          )}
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

          <div className="space-y-2">
            <Label htmlFor="fullName">Nombre completo</Label>
            <Input id="fullName" className="h-12 text-base" value={fullName} onChange={(e) => setFullName(e.target.value)} onBlur={lookup} autoComplete="off" />
            {field("fullName") && <p className="text-sm text-destructive">{field("fullName")}</p>}
          </div>
          <div className="space-y-2">
            <Label>Empresa de procedencia</Label>
            <SearchSelect
              options={companyOptions}
              value={companyId}
              onChange={(id) => setCompanyId(id)}
              freeText={companyName}
              onFreeText={setCompanyName}
              placeholder="Busca la empresa o escribe el nombre"
              error={field("companyName")}
            />
          </div>
        </CardContent>
      </Card>

      {/* Visita */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Visita</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label>¿A quién visita?</Label>
            <SearchSelect
              options={hostOptions}
              value={hostId}
              onChange={(id, label) => {
                setHostId(id);
                if (id && !authorizedBy) setAuthorizedBy(label);
              }}
              placeholder="Busca al empleado anfitrión"
              error={field("hostEmployeeId")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reason">Asunto / motivo</Label>
            <NativeSelect id="reason" className="h-12 text-base" value={reasonId} onChange={(e) => setReasonId(e.target.value)}>
              <option value="">Selecciona…</option>
              {options.reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </NativeSelect>
            {field("reasonId") && <p className="text-sm text-destructive">{field("reasonId")}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reasonText">Detalle del asunto (opcional)</Label>
            <Input id="reasonText" className="h-12 text-base" value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="authorizedBy">Quién autoriza o solicita el ingreso</Label>
            <Input id="authorizedBy" className="h-12 text-base" value={authorizedBy} onChange={(e) => setAuthorizedBy(e.target.value)} />
            {field("authorizedBy") && <p className="text-sm text-destructive">{field("authorizedBy")}</p>}
          </div>
        </CardContent>
      </Card>

      {/* Gafete (solo si el módulo de gafetes está activo en la caseta) */}
      {badgesOn && (
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Gafete y nivel de acceso</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {badges.length === 0 ? (
            <Alert variant="warning">No hay gafetes disponibles para {(PERSON_TYPE[personType] ?? "").toLowerCase()} en {siteName}. Avisa al supervisor.</Alert>
          ) : (
            <NativeSelect className="h-12 text-base" value={badgeId} onChange={(e) => setBadgeId(e.target.value)} aria-label="Gafete">
              <option value="">Selecciona el gafete que entregas…</option>
              {badges.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.folio} · {b.level}
                </option>
              ))}
            </NativeSelect>
          )}
          {field("badgeId") && <p className="text-sm text-destructive">{field("badgeId")}</p>}
          {badge && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
              <span className="size-5 rounded-full border" style={{ backgroundColor: badge.color }} aria-hidden />
              <span className="font-semibold">{badge.level}</span>
              <span className="text-muted-foreground">Zonas: {badge.zones.map((z) => ZONE_TYPE[z] ?? z).join(", ") || "—"}</span>
              {badge.requiresEscort && <span className="font-semibold text-warning">Requiere escolta</span>}
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* Fotos */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Fotografías</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-2">
          <CameraCapture label="Foto de la persona" facing="user" value={personPhoto} onChange={setPersonPhoto} error={field("personPhoto")} hint="Rostro de frente" />
          <CameraCapture label="Foto de la identificación" value={idPhoto} onChange={setIdPhoto} error={field("idPhoto")} hint="Identificación por el frente" />
        </CardContent>
      </Card>

      {/* Pertenencias */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">Pertenencias / equipo declarado</CardTitle>
          <Button type="button" variant="outline" onClick={() => setItems((x) => [...x, { description: "", serialNumber: "" }])} disabled={items.length >= 20}>
            <Plus /> Agregar
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {items.length === 0 && <p className="text-sm text-muted-foreground">Sin equipo declarado. Agrega laptops, herramientas o equipo con número de serie para verificarlo a la salida.</p>}
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[2fr_1fr_auto] gap-2">
              <Input
                className="h-12"
                placeholder="Descripción (ej. Laptop Dell)"
                value={it.description}
                onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, description: e.target.value } : y)))}
              />
              <Input
                className="h-12"
                placeholder="Nº de serie"
                value={it.serialNumber}
                onChange={(e) => setItems((x) => x.map((y, j) => (j === i ? { ...y, serialNumber: e.target.value } : y)))}
              />
              <Button type="button" variant="ghost" size="icon" className="h-12 w-12" onClick={() => setItems((x) => x.filter((_, j) => j !== i))} aria-label="Quitar">
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="space-y-2 pt-2">
            <Label htmlFor="notes">Observaciones</Label>
            <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          </div>
          <CustomFieldInputs fields={fieldsFor(customFields, personType)} values={custom} onChange={setCustom} />
        </CardContent>
      </Card>

      {/* Aviso y firma */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Reglamento y aviso de privacidad</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="max-h-32 overflow-auto rounded-md border bg-muted/40 p-3 text-sm">{privacyNotice}</p>
          <label className="flex cursor-pointer items-start gap-3 text-base">
            <input type="checkbox" className="mt-1 size-6" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
            La persona leyó y acepta el reglamento de acceso y el aviso de privacidad.
          </label>
          {field("privacyAccepted") && <p className="text-sm text-destructive">{field("privacyAccepted")}</p>}
          <SignaturePad onChange={setSignature} error={field("signature")} />
        </CardContent>
      </Card>

      {supervisorNeeded ? (
        <Card className="border-2 border-warning">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <AlertTriangle className="size-5 text-warning" /> Autorización de supervisor requerida
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {supervisorNeeded.reasons.map((r) => (
              <p key={r} className="font-medium">
                • {r}
              </p>
            ))}
            <p className="text-sm text-muted-foreground">Se generó una alerta. El supervisor debe capturar sus credenciales y la justificación en este dispositivo.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input className="h-12" placeholder="Usuario del supervisor" value={sup.username} onChange={(e) => setSup({ ...sup, username: e.target.value })} autoComplete="off" />
              <Input className="h-12" type="password" placeholder="Contraseña" value={sup.password} onChange={(e) => setSup({ ...sup, password: e.target.value })} autoComplete="off" />
              <Input className="h-12" inputMode="numeric" placeholder="Código 2FA (si aplica)" value={sup.totp} onChange={(e) => setSup({ ...sup, totp: e.target.value })} autoComplete="off" />
            </div>
            <Textarea placeholder="Justificación (mínimo 10 caracteres)" value={sup.justification} onChange={(e) => setSup({ ...sup, justification: e.target.value })} rows={2} />
            {(field("supervisor.justification") || field("supervisor.username") || field("supervisor.password")) && (
              <p className="text-sm text-destructive">{field("supervisor.justification") ?? field("supervisor.username") ?? field("supervisor.password")}</p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="button" size="xl" className="flex-1" onClick={() => submit(true)} disabled={pending}>
                <ShieldCheck /> Autorizar y registrar entrada
              </Button>
              <Link href="/caseta" className={buttonVariants({ size: "xl", variant: "outline" })}>
                No autorizar
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Button type="submit" size="xl" variant="success" className="w-full" disabled={pending}>
          <LogIn /> {pending ? "Registrando…" : blocked ? "Registrar intento (acceso negado)" : "Registrar entrada"}
        </Button>
      )}
    </form>
  );
}
