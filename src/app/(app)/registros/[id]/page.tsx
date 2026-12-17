import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { RecordHistory } from "@/components/app/record-history";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma, withSiteScope } from "@/lib/db";
import { evidenceUrl } from "@/lib/storage";
import { ACCESS_STATUS, ALERT_SEVERITY, ALERT_STATUS, ALERT_TYPE, PERSON_TYPE, ZONE_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { Amendments } from "./amendments";
import { CustomFieldsCard } from "@/components/app/custom-fields-card";
import { maskTail } from "@/lib/mask";
import { siteAllowed } from "@/lib/security/anomalies";

export const dynamic = "force-dynamic";

const KIND_LABEL: Record<string, string> = { PERSON_PHOTO: "Fotografía", ID_PHOTO: "Identificación", SIGNATURE: "Firma" };

export default async function RegistroPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await requirePagePermission("records.view");
  const { id } = await params;
  // RLS: segunda capa de aislamiento por sitio (SEC-020)
  const r = await withSiteScope(user.siteIds, () => prisma.accessRecord.findFirst({
    where: { id, deletedAt: null },
    include: {
      site: true,
      badge: true,
      accessLevel: true,
      hostEmployee: true,
      employee: true,
      idType: true,
      reason: true,
      visit: true,
      items: true,
      alerts: { orderBy: { createdAt: "asc" } },
      entryCheckpoint: true,
      exitCheckpoint: true,
      entryUser: true,
      exitUser: true,
    },
  }));
  if (!r || !(await siteAllowed(user, r.siteId, "record"))) notFound();
  const flash = await searchParams;
  const [evidences, auths, amendments] = await Promise.all([
    prisma.evidence.findMany({ where: { entityType: "AccessRecord", entityId: r.id, purgedAt: null }, orderBy: { createdAt: "asc" } }),
    prisma.exceptionAuthorization.findMany({ where: { entityType: "AccessRecord", entityId: r.id }, include: { grantedBy: true, requestedBy: true } }),
    prisma.recordAmendment.findMany({
      where: { entityType: "AccessRecord", entityId: r.id },
      include: { requestedBy: { select: { name: true } }, reviewedBy: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const tz = r.site.timezone;
  const row = (k: string, v: React.ReactNode) => (
    <div className="grid grid-cols-[10rem_1fr] gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{k}</span>
      <span>{v ?? "—"}</span>
    </div>
  );

  return (
    <>
      <PageHeader title={r.fullNameSnapshot} description={`${PERSON_TYPE[r.personType]} · ${r.site.name}`} actions={<Badge className="text-sm">{ACCESS_STATUS[r.status]}</Badge>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Datos del registro</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {row("Empresa", r.companySnapshot)}
              {r.employee && row("Nº de empleado", r.employee.employeeNumber)}
              {row("Identificación", r.idType ? `${r.idType.name} ${maskTail(r.idNumber)}` : null)}
              {row("Anfitrión", r.hostEmployee ? `${r.hostEmployee.fullName}${r.hostConfirmedAt ? ` (confirmó ${formatSiteDateTime(r.hostConfirmedAt, tz)})` : " (sin confirmar)"}` : null)}
              {row("Asunto", [r.reason?.name, r.reasonText].filter(Boolean).join(" · ") || null)}
              {row("Autorizó / solicitó", r.authorizedBy)}
              {row("Cita", r.visit ? `Pre-registrada (${formatSiteDateTime(r.visit.scheduledStart, tz)})` : null)}
              {row("Gafete", r.badge ? `${r.badge.folio}${r.badgeReturned === false ? " · NO DEVUELTO" : r.badgeReturned ? " · devuelto" : ""}` : null)}
              {row("Nivel de acceso", r.accessLevel ? `${r.accessLevel.name} · ${r.accessLevel.allowedZoneTypes.map((z) => ZONE_TYPE[z] ?? z).join(", ")}` : null)}
              {row(
                "Entrada",
                `${formatSiteDateTime(r.entryAt, tz)} · ${r.entryCheckpoint.name} · ${r.entryUser.name}${r.entrySyncedAt ? ` · capturada sin conexión, sincronizada ${formatSiteDateTime(r.entrySyncedAt, tz)}` : ""}`,
              )}
              {row(
                "Salida",
                r.exitAt
                  ? `${formatSiteDateTime(r.exitAt, tz)} · ${r.exitCheckpoint?.name ?? ""} · ${r.exitUser?.name ?? ""}${r.exitSyncedAt ? ` · capturada sin conexión, sincronizada ${formatSiteDateTime(r.exitSyncedAt, tz)}` : ""}`
                  : null,
              )}
              {r.status !== "DENIED" && row("Permanencia", formatDuration((r.exitAt ?? new Date()).getTime() - r.entryAt.getTime()))}
              {row("Aviso de privacidad", r.privacyAcceptedAt ? `Aceptado ${formatSiteDateTime(r.privacyAcceptedAt, tz)} (versión ${r.privacyNoticeVersion ?? "—"})` : null)}
              {row("Observaciones", r.notes)}
              {row("Obs. de salida", r.exitNotes)}
            </CardContent>
          </Card>

          <CustomFieldsCard entity="ACCESS_RECORD" values={r.customFields} version={r.customFieldsVersion} />

          {evidences.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Evidencias</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                {evidences.map((e) => (
                  <figure key={e.id} className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={evidenceUrl(e.id, user.id)} alt={KIND_LABEL[e.kind] ?? e.kind} className="aspect-[4/3] w-full rounded-md border bg-white object-contain" />
                    <figcaption className="text-xs text-muted-foreground">{KIND_LABEL[e.kind] ?? e.kind}</figcaption>
                  </figure>
                ))}
              </CardContent>
            </Card>
          )}

          {r.items.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pertenencias declaradas</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                {r.items.map((i) => (
                  <p key={i.id}>
                    {i.description}
                    {i.serialNumber ? ` · S/N ${i.serialNumber}` : ""} —{" "}
                    {i.verifiedAtExit === null ? "pendiente" : i.verifiedAtExit ? "verificado a la salida" : "NO verificado a la salida"}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {(r.alerts.length > 0 || auths.length > 0) && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Alertas y autorizaciones</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {r.alerts.map((a) => (
                  <div key={a.id}>
                    <Badge variant={a.severity === "CRITICAL" || a.severity === "HIGH" ? "destructive" : "warning"}>{ALERT_SEVERITY[a.severity]}</Badge>{" "}
                    {ALERT_TYPE[a.type]} · {ALERT_STATUS[a.status]}
                    <p className="text-xs text-muted-foreground">{a.title}</p>
                  </div>
                ))}
                {auths.map((a) => (
                  <div key={a.id} className="rounded-md border p-2">
                    <p className="font-medium">Excepción autorizada por {a.grantedBy.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Solicitó {a.requestedBy.name} · {formatSiteDateTime(a.createdAt, tz)}
                    </p>
                    <p className="mt-1">{a.justification}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          <Amendments
            record={r}
            amendments={amendments}
            tz={tz}
            userId={user.id}
            canAmend={user.permissions.has("record.edit.closed")}
            flash={flash}
          />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historial (auditoría)</CardTitle>
            </CardHeader>
            <CardContent>
              <RecordHistory entityType="AccessRecord" entityId={r.id} timezone={tz} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
