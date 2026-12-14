import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ALERT_SEVERITY, ALERT_STATUS, PERSON_TYPE } from "@/lib/labels";
import { SEVERITY_VARIANT } from "@/lib/alerts/variants";
import type { HandoverSummary } from "@/lib/shift/service";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";

/** Resumen de entrega de turno (en vivo o congelado en una entrega ya firmada). */
export function SummaryView({ s, tz }: { s: HandoverSummary; tz: string }) {
  const m = s.movements;
  const openAlerts = s.alerts.filter((a) => a.status !== "RESOLVED");
  return (
    <div className="space-y-4" data-testid="handover-summary">
      <p className="text-sm text-muted-foreground">
        Periodo: {formatSiteDateTime(s.since, tz)} → {formatSiteDateTime(s.until, tz)}
      </p>
      <div className="grid gap-4 md:grid-cols-2 print:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Movimientos en esta caseta</CardTitle>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="text-left font-medium" />
                  <th className="text-right font-medium">Entradas</th>
                  <th className="text-right font-medium">Salidas</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                <Row label="Personas" a={m.personEntries} b={m.personExits} />
                <Row label="Vehículos" a={m.vehicleEntries} b={m.vehicleExits} />
                <Row label="Carga" a={m.cargoEntries} b={m.cargoExits} />
                <Row label="Utilitarios (regreso / salida)" a={m.utilityReturns} b={m.utilityDepartures} />
              </tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dentro del sitio ahora</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-semibold" data-testid="handover-inside">
              Personas: {s.inside.personsTotal}
            </p>
            <p className="text-muted-foreground">
              {Object.entries(s.inside.persons)
                .map(([k, v]) => `${PERSON_TYPE[k] ?? k}: ${v}`)
                .join(" · ") || "—"}
            </p>
            <p>Vehículos ligeros: {s.inside.vehicles}</p>
            <p>
              Unidades de carga: {s.inside.cargo}
              {s.inside.blocked > 0 && <span className="font-semibold text-destructive"> ({s.inside.blocked} con salida bloqueada)</span>}
            </p>
            <p>Remolques en patio: {s.inside.yard}</p>
            <p>Utilitarios fuera: {s.inside.utilitiesOut}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Gafetes pendientes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>Asignados a personas dentro: {s.badges.assigned.length}</p>
            {s.badges.assigned.length > 0 && (
              <p className="text-muted-foreground">{s.badges.assigned.map((b) => `${b.folio} (${b.name})`).join(", ")}</p>
            )}
            {s.badges.notReturned.length > 0 && (
              <div>
                <p className="font-semibold text-destructive">No devueltos en el periodo: {s.badges.notReturned.length}</p>
                <ul className="text-muted-foreground">
                  {s.badges.notReturned.map((b, i) => (
                    <li key={i}>
                      {b.folio} · {b.name} · salió {formatSiteTime(b.exitAt, tz)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(s.badges.lostTotal ?? 0) > 0 && <p className="text-muted-foreground">Gafetes extraviados en el sitio (total): {s.badges.lostTotal}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Alertas</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              Sin resolver: <span className={openAlerts.length ? "font-semibold text-destructive" : ""}>{openAlerts.length}</span> · resueltas en el periodo:{" "}
              {s.alerts.length - openAlerts.length}
            </p>
            <ul className="space-y-1">
              {s.alerts.slice(0, 12).map((a) => (
                <li key={a.id} className="flex items-center gap-2">
                  <Badge variant={SEVERITY_VARIANT[a.severity as keyof typeof SEVERITY_VARIANT] ?? "secondary"}>{ALERT_SEVERITY[a.severity] ?? a.severity}</Badge>
                  <Link href={`/alertas/${a.id}`} className="flex-1 truncate hover:underline">
                    {a.title}
                  </Link>
                  <span className="text-xs text-muted-foreground">{ALERT_STATUS[a.status] ?? a.status}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Novedades del periodo ({s.log.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {s.log.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin novedades.</p>
          ) : (
            <ul className="divide-y text-sm">
              {s.log.map((l, i) => (
                <li key={i} className="py-2">
                  <span className="text-muted-foreground">
                    {formatSiteTime(l.at, tz)} · {l.user}:
                  </span>{" "}
                  <span className="whitespace-pre-wrap">{l.text}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Row({ label, a, b }: { label: string; a: number; b: number }) {
  return (
    <tr className="border-t">
      <td className="py-1">{label}</td>
      <td className="py-1 text-right">{a}</td>
      <td className="py-1 text-right">{b}</td>
    </tr>
  );
}
