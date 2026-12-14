import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { visitQrDataUrl, visitScope } from "@/lib/visits/service";
import { VISIT_STATUS } from "@/lib/labels";
import { formatSiteDate, formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { CancelVisitButton, PrintButton } from "./cancel-button";

export const dynamic = "force-dynamic";

export default async function VisitaPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nueva?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.permissions.has("visit.preregister") && !user.permissions.has("visit.preregister.any")) redirect("/sin-acceso");
  const { id } = await params;
  const { nueva } = await searchParams;
  const v = await prisma.visit.findFirst({
    where: { AND: [{ id }, await visitScope(user)] },
    include: { site: true, hostEmployee: true, company: true, reason: true, accessRecords: { orderBy: { entryAt: "desc" }, take: 1 } },
  });
  if (!v) notFound();
  const tz = v.site.timezone;
  const qr = v.status === "SCHEDULED" ? await visitQrDataUrl(v.qrToken) : null;
  const rec = v.accessRecords[0];
  return (
    <>
      <PageHeader title={`Cita de ${v.visitorName}`} description={`${v.site.name} · ${formatSiteDate(v.scheduledStart, tz)}`} actions={<PrintButton />} />
      {nueva && (
        <Alert variant="success" className="mb-4">
          Cita creada. {v.visitorEmail ? `Se envió el QR a ${v.visitorEmail}.` : "Comparte o imprime este QR para el visitante."}
        </Alert>
      )}
      <div className="grid gap-6 md:grid-cols-[auto_1fr]">
        {qr ? (
          <Card className="p-4 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Código QR de la cita" className="mx-auto size-64" />
            <p className="mt-2 text-sm text-muted-foreground">Presentar en caseta con identificación oficial</p>
          </Card>
        ) : (
          <Card className="flex size-64 items-center justify-center p-4 text-center text-muted-foreground">QR inactivo ({VISIT_STATUS[v.status]})</Card>
        )}
        <Card>
          <CardContent className="space-y-2 p-6 text-sm">
            <p>
              <Badge>{VISIT_STATUS[v.status]}</Badge>
            </p>
            <p><span className="text-muted-foreground">Visitante:</span> {v.visitorName}{v.visitorEmail ? ` · ${v.visitorEmail}` : ""}</p>
            <p><span className="text-muted-foreground">Empresa:</span> {v.company?.legalName ?? v.visitorCompanyName ?? "—"}</p>
            <p><span className="text-muted-foreground">Anfitrión:</span> {v.hostEmployee.fullName}</p>
            <p><span className="text-muted-foreground">Motivo:</span> {v.reason?.name ?? "—"}</p>
            <p>
              <span className="text-muted-foreground">Horario:</span> {formatSiteDateTime(v.scheduledStart, tz)}–{formatSiteTime(v.scheduledEnd, tz)} (hora de {v.site.name})
            </p>
            {v.notes && <p><span className="text-muted-foreground">Notas:</span> {v.notes}</p>}
            {rec && (
              <p>
                <span className="text-muted-foreground">Llegada:</span> {formatSiteDateTime(rec.entryAt, tz)}
                {rec.exitAt ? ` · Salida: ${formatSiteDateTime(rec.exitAt, tz)}` : ""}
              </p>
            )}
            {v.status === "SCHEDULED" && (
              <div className="pt-4 print:hidden">
                <CancelVisitButton visitId={v.id} />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
