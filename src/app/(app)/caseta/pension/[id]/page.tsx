import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Megaphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { pensionStayDetail } from "@/lib/pension/queries";
import { DOCK_CALL_PRIORITY, DOCK_CALL_STATUS, PENSION_KIND, PENSION_STATUS, SEAL_TYPE, TRAILER_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { casetaContext } from "../../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { LeaveForm } from "./leave-form";

export const dynamic = "force-dynamic";

export default async function PensionStayPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("pension.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.any("pension")) return <ModuleOff title="Patio pensión no disponible" reason={cfg.reason("pension.entry")} />;
  const { id } = await params;
  const s = await pensionStayDetail(checkpoint.siteId, id);
  if (!s) notFound();
  const tz = checkpoint.site.timezone;
  const open = s.status === "IN_PENSION" || s.status === "CALLED";
  const rows: [string, string | null | undefined][] = [
    ["Tipo", PENSION_KIND[s.kind]],
    ["Transportista", s.carrierSnapshot],
    ["Operador", s.driverName],
    ["Licencia federal", s.licenseNumber],
    ["Tracto", s.tractorEconomic ? `${s.tractorEconomic} · ${s.tractorPlate}` : null],
    ["Remolque", s.trailerEconomic ? `${s.trailerEconomic}${s.trailerPlate ? ` · ${s.trailerPlate}` : ""}${s.trailerType ? ` · ${TRAILER_TYPE[s.trailerType]}` : ""}` : null],
    ["Contenedor", s.containerNumber],
    ["Movimiento", s.movementType.name],
    ["Operación", s.operationType.name],
    ["Embarque", s.shipmentCode],
    ["Referencia del cliente", s.customerRef],
    ["Estado", s.loaded ? "Cargada" : "Vacía"],
    ["Cajón", s.location],
    ["Llegada", `${formatSiteDateTime(s.arrivedAt, tz)} · ${s.arrivalCheckpoint.name} · ${s.arrivalUser.name}`],
    ["Tiempo en pensión", formatDuration((s.departedAt ?? new Date()).getTime() - s.arrivedAt.getTime())],
    ["Salida", s.departedAt ? `${formatSiteDateTime(s.departedAt, tz)}${s.departureUser ? ` · ${s.departureUser.name}` : ""}` : null],
    ["Motivo de salida", s.departureNotes],
    ["Observaciones", s.notes],
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/caseta/pension" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Patio pensión
        </Link>
        <h1 className="text-2xl font-bold">{s.tractorEconomic ? `Tracto ${s.tractorEconomic}` : `Remolque ${s.trailerEconomic}`}</h1>
        <Badge variant={open ? "success" : "secondary"}>{PENSION_STATUS[s.status]}</Badge>
      </div>
      <Card>
        <CardContent className="grid gap-4 p-6 sm:grid-cols-[auto_1fr]">
          {s.driverPhoto && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={s.driverPhoto} alt="Foto del operador" className="size-32 rounded-lg object-cover" />
          )}
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="font-medium">{v}</dd>
                </div>
              ))}
          </dl>
        </CardContent>
      </Card>
      {s.seals.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="size-4" /> Sellos registrados a la llegada
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {s.seals.map((x) => (
              <div key={x.id} className="flex items-center gap-3 rounded-md border p-2">
                {x.photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={x.photo} alt={`Foto del sello ${x.number}`} className="size-16 rounded object-cover" />
                )}
                <div className="text-sm">
                  <p className="font-bold tracking-wider">{x.number}</p>
                  <p className="text-muted-foreground">
                    {SEAL_TYPE[x.type]}
                    {x.position && ` · ${x.position}`}
                  </p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
      {s.calls.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Megaphone className="size-4" /> Llamadas a andén
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {s.calls.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-semibold">{c.dock.name}</span> · {DOCK_CALL_STATUS[c.status]} · {DOCK_CALL_PRIORITY[c.priority]}
                    {c.note && <span className="block text-muted-foreground">«{c.note}»</span>}
                  </span>
                  <span className="text-muted-foreground">
                    {formatSiteDateTime(c.requestedAt, tz)} · {c.requestedBy.name}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {open && cfg.on("pension.exit") && <LeaveForm checkpointId={checkpoint.id} pensionStayId={s.id} hasCall={s.status === "CALLED"} />}
    </div>
  );
}
