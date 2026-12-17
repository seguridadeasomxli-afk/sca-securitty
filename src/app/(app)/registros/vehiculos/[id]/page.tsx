import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { RecordAlerts } from "@/components/app/record-alerts";
import { RecordHistory } from "@/components/app/record-history";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CustomFieldsCard } from "@/components/app/custom-fields-card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma, withSiteScope } from "@/lib/db";
import { evidenceUrl } from "@/lib/storage";
import { ACCESS_STATUS, PERSON_TYPE, VEHICLE_CATEGORY, VEHICLE_CHECK } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { siteAllowed } from "@/lib/security/anomalies";

export const dynamic = "force-dynamic";

export default async function VehicleRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("records.view");
  const { id } = await params;
  const v = await withSiteScope(user.siteIds, () => prisma.vehicleAccess.findFirst({
    where: { id, deletedAt: null },
    include: {
      site: true,
      entryCheckpoint: true,
      exitCheckpoint: true,
      entryUser: true,
      exitUser: true,
      occupants: { orderBy: { entryAt: "asc" } },
      alerts: { orderBy: { createdAt: "asc" } },
    },
  }));
  if (!v || !(await siteAllowed(user, v.siteId, "vehicle-record"))) notFound();
  const [evidences, auths] = await Promise.all([
    prisma.evidence.findMany({ where: { entityType: "VehicleAccess", entityId: v.id, purgedAt: null }, orderBy: { createdAt: "asc" } }),
    prisma.exceptionAuthorization.findMany({ where: { entityType: "VehicleAccess", entityId: v.id }, include: { grantedBy: true, requestedBy: true } }),
  ]);
  const tz = v.site.timezone;
  const checklist = (v.checklist as Record<string, boolean> | null) ?? {};
  const row = (k: string, val: React.ReactNode) => (
    <div className="grid grid-cols-[10rem_1fr] gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{k}</span>
      <span>{val || "—"}</span>
    </div>
  );

  return (
    <>
      <PageHeader title={`Vehículo ${v.plate}`} description={`${VEHICLE_CATEGORY[v.category]} · ${v.site.name}`} actions={<Badge className="text-sm">{ACCESS_STATUS[v.status]}</Badge>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Datos del registro</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {row("Placas", `${v.plate}${v.plateState ? ` (${v.plateState})` : ""}`)}
              {row("Vehículo", [v.vehicleType, v.make, v.model, v.color].filter(Boolean).join(" "))}
              {row("Conductor", v.driverName)}
              {row("Cajón", v.parkingSpot)}
              {row("Entrada", `${formatSiteDateTime(v.entryAt, tz)} · ${v.entryCheckpoint.name} · ${v.entryUser.name}`)}
              {row("Salida", v.exitAt ? `${formatSiteDateTime(v.exitAt, tz)} · ${v.exitCheckpoint?.name ?? ""} · ${v.exitUser?.name ?? ""}` : null)}
              {v.status !== "DENIED" && row("Permanencia", formatDuration((v.exitAt ?? new Date()).getTime() - v.entryAt.getTime()))}
              {row(
                "Revisión visual",
                Object.keys(checklist).length
                  ? Object.entries(checklist)
                      .map(([k, ok]) => `${VEHICLE_CHECK[k] ?? k}: ${ok ? "sí" : "NO"}`)
                      .join(" · ")
                  : null,
              )}
              {row("Observaciones", v.notes)}
            </CardContent>
          </Card>
          <CustomFieldsCard entity="VEHICLE_ACCESS" values={v.customFields} version={v.customFieldsVersion} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Ocupantes ({v.occupantCount})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {v.occupants.length
                ? v.occupants.map((o) => (
                    <p key={o.id}>
                      <Link href={`/registros/${o.id}`} className="font-medium text-primary hover:underline">
                        {o.fullNameSnapshot}
                      </Link>{" "}
                      · {PERSON_TYPE[o.personType]} · {ACCESS_STATUS[o.status]}
                    </p>
                  ))
                : v.occupantNames.map((n) => <p key={n}>{n}</p>)}
            </CardContent>
          </Card>
          {evidences.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Fotografías</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                {evidences.map((e) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={e.id} src={evidenceUrl(e.id, user.id)} alt="Fotografía del vehículo" className="aspect-[4/3] w-full rounded-md border bg-white object-contain" />
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <RecordAlerts timezone={tz} alerts={v.alerts} authorizations={auths} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historial (auditoría)</CardTitle>
            </CardHeader>
            <CardContent>
              <RecordHistory entityType="VehicleAccess" entityId={v.id} timezone={tz} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
