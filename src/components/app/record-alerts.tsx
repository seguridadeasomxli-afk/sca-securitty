import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ALERT_SEVERITY, ALERT_STATUS, ALERT_TYPE } from "@/lib/labels";
import { formatSiteDateTime } from "@/lib/time";

interface Props {
  timezone: string;
  alerts: { id: string; severity: string; type: string; status: string; title: string; createdAt: Date }[];
  authorizations: { id: string; type?: string; justification: string; createdAt: Date; grantedBy: { name: string }; requestedBy: { name: string } }[];
}

const AUTH_TYPE: Record<string, string> = { SEAL_RELEASE: "Liberación de salida (sellos/inspección)" };

/** Alertas del registro y autorizaciones de supervisor (excepciones y liberaciones). */
export function RecordAlerts({ timezone, alerts, authorizations }: Props) {
  if (!alerts.length && !authorizations.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Alertas y autorizaciones</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {alerts.map((a) => (
          <div key={a.id}>
            <Badge variant={a.severity === "CRITICAL" || a.severity === "HIGH" ? "destructive" : "warning"}>{ALERT_SEVERITY[a.severity]}</Badge> {ALERT_TYPE[a.type] ?? a.type} ·{" "}
            {ALERT_STATUS[a.status]}
            <p className="text-xs text-muted-foreground">
              {a.title} · {formatSiteDateTime(a.createdAt, timezone)}
            </p>
          </div>
        ))}
        {authorizations.map((a) => (
          <div key={a.id} className="rounded-md border p-2">
            <p className="font-medium">
              {(a.type && AUTH_TYPE[a.type]) ?? "Excepción"} autorizada por {a.grantedBy.name}
            </p>
            <p className="text-xs text-muted-foreground">
              Solicitó {a.requestedBy.name} · {formatSiteDateTime(a.createdAt, timezone)}
            </p>
            <p className="mt-1">{a.justification}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
