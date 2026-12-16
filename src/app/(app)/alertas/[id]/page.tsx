import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { RecordHistory } from "@/components/app/record-history";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ALERT_STATUS_VARIANT, SEVERITY_VARIANT } from "@/lib/alerts/variants";
import { can, requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { ALERT_SEVERITY, ALERT_STATUS, ALERT_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { AlertActions } from "./alert-actions";
import { siteAllowed } from "@/lib/security/anomalies";

export const dynamic = "force-dynamic";

const DETAIL_LABEL: Record<string, string> = {
  expected: "Sellos registrados",
  actual: "Sellos capturados",
  reasons: "Motivos",
  phase: "Momento",
  level: "Nivel",
  minutes: "Minutos dentro",
  limitMinutes: "Límite (min)",
  documents: "Documentos",
  expectedReturnAt: "Regreso estimado",
  returnedAt: "Regresó",
  reason: "Causa",
  hours: "Horario",
  failed: "Puntos con hallazgo",
};

function show(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "object" && x ? Object.values(x).join(" · ") : String(x))).join(", ") || "—";
  if (typeof v === "object") return JSON.stringify(v);
  if (v === "warn") return "Cerca del límite";
  if (v === "over") return "Excedido";
  return String(v);
}

export default async function AlertaPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("alerts.view");
  const { id } = await params;
  const a = await prisma.alert.findUnique({
    where: { id },
    include: {
      site: true,
      checkpoint: true,
      acknowledgedBy: true,
      resolvedBy: true,
      accessRecord: { select: { id: true, fullNameSnapshot: true } },
      vehicleAccess: { select: { id: true, plate: true } },
      cargoAccess: { select: { id: true, tractorEconomic: true, tractorPlate: true, status: true, releaseAuthorizationId: true } },
    },
  });
  if (!a || !(await siteAllowed(user, a.siteId, "alert"))) notFound();
  const tz = a.site.timezone;
  const details = (a.details && typeof a.details === "object" && !Array.isArray(a.details) ? a.details : {}) as Record<string, unknown>;
  const ca = a.cargoAccess;
  const releasable = ca && ca.status === "EXIT_BLOCKED" && !ca.releaseAuthorizationId && (a.type === "SEAL_MISMATCH" || a.type === "INSPECTION_REJECTED");
  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[10rem_1fr] gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{k}</span>
      <span>{v || "—"}</span>
    </div>
  );

  return (
    <>
      <PageHeader
        title={a.title}
        description={`${ALERT_TYPE[a.type]} · ${a.site.name}`}
        actions={
          <div className="flex gap-2">
            <Badge variant={SEVERITY_VARIANT[a.severity]} className="text-sm">
              {ALERT_SEVERITY[a.severity]}
            </Badge>
            <Badge variant={ALERT_STATUS_VARIANT[a.status]} className="text-sm">
              {ALERT_STATUS[a.status]}
            </Badge>
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Detalle</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {row("Generada", `${formatSiteDateTime(a.createdAt, tz)}${a.checkpoint ? ` · ${a.checkpoint.name}` : ""}`)}
              {a.accessRecord &&
                row(
                  "Registro",
                  <Link href={`/registros/${a.accessRecord.id}`} className="text-primary hover:underline">
                    {a.accessRecord.fullNameSnapshot}
                  </Link>,
                )}
              {a.vehicleAccess &&
                row(
                  "Vehículo",
                  <Link href={`/registros/vehiculos/${a.vehicleAccess.id}`} className="text-primary hover:underline">
                    {a.vehicleAccess.plate}
                  </Link>,
                )}
              {ca &&
                row(
                  "Unidad de carga",
                  <Link href={`/registros/carga/${ca.id}`} className="text-primary hover:underline">
                    Tracto {ca.tractorEconomic ?? ca.tractorPlate}
                  </Link>,
                )}
              {Object.entries(details)
                .filter(([k]) => !["tripId", "documentId"].includes(k))
                .map(([k, v]) => row(DETAIL_LABEL[k] ?? k, show(v)))}
              {row("Atendió", a.acknowledgedBy ? `${a.acknowledgedBy.name} · ${formatSiteDateTime(a.acknowledgedAt!, tz)} (en ${formatDuration(a.acknowledgedAt!.getTime() - a.createdAt.getTime())})` : null)}
              {row("Resolvió", a.resolvedBy ? `${a.resolvedBy.name} · ${formatSiteDateTime(a.resolvedAt!, tz)}` : null)}
              {row("Resolución", a.resolution)}
              {ca?.releaseAuthorizationId && ca.status === "EXIT_BLOCKED" && row("Liberación", "Salida liberada a distancia; pendiente de registrarse en caseta.")}
            </CardContent>
          </Card>
          {(can(user, "alerts.manage") || can(user, "seal.release")) && a.status !== "RESOLVED" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Atención</CardTitle>
              </CardHeader>
              <CardContent>
                <AlertActions
                  alertId={a.id}
                  status={a.status}
                  canManage={can(user, "alerts.manage")}
                  canRelease={can(user, "seal.release")}
                  releaseLabel={releasable ? `Salida bloqueada del tracto ${ca!.tractorEconomic ?? ca!.tractorPlate}` : null}
                />
              </CardContent>
            </Card>
          )}
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Historial (auditoría)</CardTitle>
          </CardHeader>
          <CardContent>
            <RecordHistory entityType="Alert" entityId={a.id} timezone={tz} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
