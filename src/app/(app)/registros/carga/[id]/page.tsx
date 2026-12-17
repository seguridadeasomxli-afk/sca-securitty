import { withSiteScope } from "@/lib/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { User } from "lucide-react";
import { CargoFacts, InspectionsCard, SealsCard } from "@/components/app/cargo-summary";
import { PageHeader } from "@/components/app/page-header";
import { CustomFieldsCard } from "@/components/app/custom-fields-card";
import { RecordAlerts } from "@/components/app/record-alerts";
import { RecordHistory } from "@/components/app/record-history";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoDetail } from "@/lib/cargo/queries";
import { ACCESS_STATUS, PERSON_TYPE } from "@/lib/labels";
import { siteAllowed } from "@/lib/security/anomalies";

export const dynamic = "force-dynamic";

export default async function CargoRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("records.view");
  const { id } = await params;
  const detail = await withSiteScope(user.siteIds, () => cargoDetail(id));
  if (!detail || !(await siteAllowed(user, detail.ca.siteId, "cargo-record"))) notFound();
  const { ca } = detail;
  const tz = ca.site.timezone;

  return (
    <>
      <PageHeader
        title={`Tracto ${ca.tractorEconomic ?? ca.tractorPlate}`}
        description={`${ca.carrierSnapshot} · ${ca.movementType.name} · ${ca.site.name}`}
        actions={<Badge className="text-sm">{ACCESS_STATUS[ca.status]}</Badge>}
      />
      {ca.status === "EXIT_BLOCKED" && ca.blockedReason && (
        <p role="alert" className="mb-4 rounded-md border-2 border-destructive bg-destructive/10 p-3 text-sm font-medium text-destructive">
          Salida bloqueada: {ca.blockedReason}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Datos de la unidad</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 sm:flex-row">
              {detail.driverPhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={detail.driverPhotoUrl} alt={`Foto de ${ca.driverName}`} className="size-32 shrink-0 rounded-lg object-cover" />
              ) : (
                <div className="flex size-32 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <User className="size-10 text-muted-foreground" />
                </div>
              )}
              <div className="flex-1">
                <CargoFacts detail={detail} />
              </div>
            </CardContent>
          </Card>
          <CustomFieldsCard entity="CARGO_ACCESS" values={ca.customFields} version={ca.customFieldsVersion} />
          <SealsCard detail={detail} />
          <InspectionsCard detail={detail} />
          {ca.occupants.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Personas en cabina</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {ca.occupants.map((o) => (
                  <p key={o.id}>
                    <Link href={`/registros/${o.id}`} className="font-medium text-primary hover:underline">
                      {o.fullNameSnapshot}
                    </Link>{" "}
                    · {PERSON_TYPE[o.personType]} · {ACCESS_STATUS[o.status]}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          <RecordAlerts timezone={tz} alerts={ca.alerts} authorizations={detail.authorizations} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historial (auditoría)</CardTitle>
            </CardHeader>
            <CardContent>
              <RecordHistory entityType="CargoAccess" entityId={ca.id} timezone={tz} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
