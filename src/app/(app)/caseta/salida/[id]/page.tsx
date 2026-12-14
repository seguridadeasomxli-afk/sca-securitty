import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, UserRound } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { latestEvidenceUrls } from "@/lib/storage";
import { ACCESS_STATUS, PERSON_TYPE, ZONE_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { currentCheckpoint } from "../../checkpoint";
import { ExitForm } from "./exit-form";

export const dynamic = "force-dynamic";

export default async function ExitDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("access.exit.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { id } = await params;
  const r = await prisma.accessRecord.findFirst({
    where: { id, siteId: checkpoint.siteId, deletedAt: null },
    include: { badge: true, accessLevel: true, hostEmployee: true, items: true, entryCheckpoint: true, entryUser: true, employee: true },
  });
  if (!r) notFound();
  const photos = (await latestEvidenceUrls("AccessRecord", [r.id])).get(r.id) ?? {};
  const tz = checkpoint.site.timezone;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/salida" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Atrás
        </Link>
        <h1 className="text-2xl font-bold">Salida</h1>
      </div>

      <div className="flex gap-4 rounded-xl border bg-card p-4">
        <div className="flex shrink-0 gap-2">
          {photos.PERSON_PHOTO ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photos.PERSON_PHOTO} alt="Foto de entrada" className="size-28 rounded-lg object-cover" />
          ) : (
            <div className="flex size-28 items-center justify-center rounded-lg bg-muted">
              <UserRound className="size-10 text-muted-foreground" />
            </div>
          )}
          {photos.ID_PHOTO && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photos.ID_PHOTO} alt="Identificación" className="hidden h-28 w-40 rounded-lg object-cover sm:block" />
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <p className="text-xl font-bold">{r.fullNameSnapshot}</p>
          <p className="text-sm text-muted-foreground">
            {PERSON_TYPE[r.personType]}
            {r.employee ? ` · Nº ${r.employee.employeeNumber}` : ""}
            {r.companySnapshot ? ` · ${r.companySnapshot}` : ""}
          </p>
          {r.hostEmployee && <p className="text-sm">Visitó a: {r.hostEmployee.fullName}</p>}
          <p className="text-sm">
            Entrada: {formatSiteDateTime(r.entryAt, tz)} · {r.entryCheckpoint.name} · registró {r.entryUser.name}
          </p>
          <p className="text-sm font-semibold">Permanencia: {formatDuration(Date.now() - r.entryAt.getTime())}</p>
          {r.accessLevel && (
            <p className="flex items-center gap-2 text-sm">
              <span className="size-3 rounded-full border" style={{ backgroundColor: r.accessLevel.badgeColor }} />
              {r.accessLevel.name} · {r.accessLevel.allowedZoneTypes.map((z) => ZONE_TYPE[z] ?? z).join(", ")}
            </p>
          )}
          {r.notes && <p className="text-sm text-muted-foreground">Obs.: {r.notes}</p>}
        </div>
      </div>

      {r.status !== "OPEN" ? (
        <Alert variant="warning" className="text-base">
          Este registro está <Badge variant="secondary">{ACCESS_STATUS[r.status]}</Badge>
          {r.exitAt ? ` desde ${formatSiteDateTime(r.exitAt, tz)}` : ""}.
        </Alert>
      ) : r.cargoAccessId ? (
        <Alert variant="warning">La salida de choferes se registra con la salida de la unidad de carga.</Alert>
      ) : (
        <ExitForm checkpointId={checkpoint.id} recordId={r.id} badgeFolio={r.badge?.folio ?? null} items={r.items.map((i) => ({ id: i.id, description: i.description, serialNumber: i.serialNumber }))} />
      )}
    </div>
  );
}
