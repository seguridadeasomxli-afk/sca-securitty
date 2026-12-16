import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { writeAudit } from "@/lib/audit";
import { requireRecentAuth } from "@/lib/auth/reauth";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { onceWithin } from "@/lib/rate-limit";
import { siteAllowed } from "@/lib/security/anomalies";
import { badgeQr } from "@/lib/security/signed-codes";
import { formatSiteDateTime } from "@/lib/time";
import { reissueBadgeAction } from "../actions";

export const metadata = { title: "Gafete firmado", referrer: "no-referrer" };

/** Gafete con QR firmado para imprimir (SEC-023). Ver el QR permite copiarlo: se audita. */
export default async function BadgePage({ params, searchParams }: { params: Promise<{ employeeId: string }>; searchParams: Promise<{ reemitido?: string }> }) {
  const { employeeId } = await params;
  const { reemitido } = await searchParams;
  const user = await requirePagePermission("catalogs.manage");
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, include: { site: true } });
  if (!emp || !(await siteAllowed(user, emp.siteId, "badge"))) notFound();
  await requireRecentAuth(user, `/gafetes/${encodeURIComponent(emp.id)}`);

  if (await onceWithin(`badge-print:${user.id}:${emp.id}:${emp.badgeVersion}`, 3600)) {
    await writeAudit({ userId: user.id, action: "BADGE_PRINT", entityType: "Employee", entityId: emp.id, after: { badgeVersion: emp.badgeVersion } });
  }
  const qr = await QRCode.toDataURL(badgeQr(emp.id, emp.badgeVersion), { margin: 1, width: 320, errorCorrectionLevel: "M" });
  const terminated = emp.status !== "ACTIVE";

  return (
    <>
      <PageHeader
        title="Gafete firmado"
        description={`${emp.fullName} · ${emp.employeeNumber}`}
        actions={
          <Link href={`/catalogos/empleados/${emp.id}`} className={buttonVariants({ variant: "outline" })}>
            Volver al empleado
          </Link>
        }
      />
      {reemitido && (
        <Alert variant="success" className="mb-4">
          Gafete reemitido. El gafete anterior ya no es válido en caseta: imprime y entrega este.
        </Alert>
      )}
      {terminated && (
        <Alert variant="destructive" className="mb-4">
          El empleado está dado de baja: su gafete se rechaza en caseta aunque la firma sea válida.
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-6 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} width={240} height={240} alt={`QR del gafete de ${emp.fullName}`} data-testid="badge-qr" />
            <div className="font-semibold">{emp.fullName}</div>
            <div className="text-sm text-muted-foreground">
              {emp.employeeNumber} · {emp.site.name}
            </div>
            <div className="text-xs text-muted-foreground">Versión {emp.badgeVersion}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-6 text-sm">
            <p>
              Este QR va firmado: en caseta se verifica la firma, que el empleado siga activo y que sea la versión vigente del
              gafete. Un gafete anterior o falsificado se rechaza y genera alerta de seguridad.
            </p>
            <p className="text-muted-foreground">
              {emp.badgeIssuedAt ? `Última reemisión: ${formatSiteDateTime(emp.badgeIssuedAt, emp.site.timezone)}.` : "Aún no se ha reemitido."}
            </p>
            <p>Si el gafete se perdió o se lo llevó alguien que ya no labora, reemítelo: el anterior deja de valer de inmediato.</p>
            <form action={reissueBadgeAction.bind(null, emp.id)}>
              <Button type="submit" variant="destructive">
                <RefreshCw /> Reemitir gafete (anula el anterior)
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
