import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CTPAT_POINTS } from "@/lib/ctpat";
import type { CargoDetail } from "@/lib/cargo/queries";
import { INSPECTION_PHASE, INSPECTION_RESULT, SEAL_PHASE, SEAL_TYPE, TRAILER_TYPE } from "@/lib/labels";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { maskTail } from "@/lib/mask";

/** Sellos por fase (entrada, carga, salida) con foto y resultado de validación. */
export function SealsCard({ detail }: { detail: CargoDetail }) {
  const { ca } = detail;
  const tz = ca.site.timezone;
  if (ca.seals.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Sellos de seguridad</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {(["ENTRY", "LOADING", "EXIT"] as const).map((phase) => {
          const list = ca.seals.filter((s) => s.phase === phase);
          if (!list.length) return null;
          return (
            <div key={phase} className="space-y-2">
              <p className="text-sm font-semibold">{SEAL_PHASE[phase]}</p>
              <ul className="grid gap-2 sm:grid-cols-2">
                {list.map((s) => {
                  const url = detail.sealPhoto(s.id);
                  return (
                    <li key={s.id} className="flex items-center gap-3 rounded-md border p-2">
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={url} alt={`Foto del sello ${s.number}`} className="size-14 rounded object-cover" />
                        </a>
                      ) : (
                        <div className="size-14 rounded bg-muted" />
                      )}
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="font-mono font-bold">{s.number}</p>
                        <p className="text-muted-foreground">
                          {SEAL_TYPE[s.type]} · {s.position ?? "—"} · {formatSiteTime(s.recordedAt, tz)} · {s.recordedBy.name}
                        </p>
                      </div>
                      {s.matches === true && <Badge variant="success">Coincide</Badge>}
                      {s.matches === false && <Badge variant="destructive">No coincide</Badge>}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

/** Inspecciones de 17 puntos con hallazgos y fotos. */
export function InspectionsCard({ detail }: { detail: CargoDetail }) {
  const { ca } = detail;
  if (ca.inspections.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Inspección de 17 puntos</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {ca.inspections.map((ins) => {
          const failed = ins.items.filter((i) => !i.ok);
          return (
            <div key={ins.id} className="space-y-2">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold">{INSPECTION_PHASE[ins.phase]}</span>
                <Badge variant={ins.result === "APPROVED" ? "success" : "destructive"}>{INSPECTION_RESULT[ins.result]}</Badge>
                <span className="text-muted-foreground">
                  {formatSiteDateTime(ins.performedAt, ca.site.timezone)} · {ins.performedBy.name} · {ins.items.filter((i) => i.ok).length}/17 bien
                </span>
              </p>
              {failed.length > 0 && (
                <ul className="space-y-2">
                  {failed.map((it) => {
                    const url = detail.itemPhoto(it.id);
                    return (
                      <li key={it.id} className="flex items-center gap-3 rounded-md border border-destructive/50 p-2 text-sm">
                        {url && (
                          <a href={url} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt={`Hallazgo del punto ${it.point}`} className="size-14 rounded object-cover" />
                          </a>
                        )}
                        <span>
                          <span className="font-semibold">
                            {it.point}. {CTPAT_POINTS.find((p) => p.point === it.point)?.name}
                          </span>
                          <span className="block text-muted-foreground">{it.notes}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

/** Datos principales de la unidad. */
export function CargoFacts({ detail }: { detail: CargoDetail }) {
  const { ca } = detail;
  const tz = ca.site.timezone;
  const companions = (ca.companions as { fullName?: string; name?: string }[] | null) ?? [];
  const rows: [string, string][] = [
    ["Transportista", ca.carrierSnapshot],
    ["Chofer", `${ca.driverName} · licencia ${maskTail(ca.licenseNumber)}${ca.licenseExpiresAt ? ` (vence ${formatSiteDateTime(ca.licenseExpiresAt, tz).slice(0, 10)})` : ""}`],
    ["Tracto", `${ca.tractorEconomic ?? "—"} · placas ${ca.tractorPlate}`],
    [
      "Remolque de entrada",
      ca.entryTrailerEconomic ? `${ca.entryTrailerEconomic}${ca.entryTrailerPlate ? ` · placas ${ca.entryTrailerPlate}` : ""}${ca.entryTrailer ? ` · ${TRAILER_TYPE[ca.entryTrailer.type]}` : ""}` : "Tracto solo",
    ],
    ["Contenedor", ca.containerNumber ?? "—"],
    ["Movimiento / operación", `${ca.movementType.name} · ${ca.operationType.name}`],
    ["Embarque", [ca.shipmentCode, ca.customerRef && `ref. ${ca.customerRef}`, ca.bolNumber && `CP ${ca.bolNumber}`].filter(Boolean).join(" · ") || "—"],
    ["Estado", `Entró ${ca.loadedOnEntry ? "cargada" : "vacía"}${ca.loadedOnExit === null ? "" : ` · salió ${ca.loadedOnExit ? "cargada" : "vacía"}`}`],
    [
      "Andén",
      ca.dock
        ? `${ca.dock.name}${ca.dockArrivalAt ? ` · llegó ${formatSiteTime(ca.dockArrivalAt, tz)}` : ""}${ca.dockReleasedAt ? ` · liberada ${formatSiteTime(ca.dockReleasedAt, tz)}` : ""}`
        : "Sin asignar",
    ],
    ["Entrada", `${formatSiteDateTime(ca.entryAt, tz)} · ${ca.entryCheckpoint.name} · ${ca.entryUser.name}`],
    ["Salida", ca.exitAt ? `${formatSiteDateTime(ca.exitAt, tz)} · ${ca.exitCheckpoint?.name ?? ""} · ${ca.exitUser?.name ?? ""}` : "—"],
    [
      "Remolque de salida",
      ca.status === "CLOSED" ? (ca.exitTrailerEconomic ? `${ca.exitTrailerEconomic}${ca.exitTrailerId && ca.exitTrailerId !== ca.entryTrailerId ? " (enganchado del patio)" : ""}` : "Sin remolque") : "—",
    ],
    ["Acompañantes", companions.map((c) => c.fullName ?? c.name).filter(Boolean).join(", ") || "—"],
    ["Observaciones", ca.notes ?? "—"],
  ];
  return (
    <dl className="divide-y text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[10rem_1fr] gap-3 py-2">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="whitespace-pre-line">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
