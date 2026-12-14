import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { requirePagePermission } from "@/lib/auth/session";
import { latestEvidenceUrls } from "@/lib/storage";
import { ACCESS_STATUS, PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { currentCheckpoint } from "../../../checkpoint";
import { VehicleExitForm } from "./vehicle-exit-form";

export const dynamic = "force-dynamic";

export default async function VehicleExitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { id } = await params;
  const va = await prisma.vehicleAccess.findFirst({
    where: { id, siteId: checkpoint.siteId, deletedAt: null },
    include: {
      entryCheckpoint: true,
      entryUser: true,
      occupants: { where: { status: "OPEN", deletedAt: null }, include: { items: true, badge: true }, orderBy: { entryAt: "asc" } },
    },
  });
  if (!va) notFound();
  const photos = await latestEvidenceUrls("VehicleAccess", [va.id]);
  const tz = checkpoint.site.timezone;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/salida?tipo=vehiculos" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Atrás
        </Link>
        <h1 className="text-2xl font-bold">Salida de vehículo</h1>
      </div>
      <VehicleExitForm
        checkpointId={checkpoint.id}
        vehicle={{
          id: va.id,
          plate: va.plate,
          category: VEHICLE_CATEGORY[va.category] ?? va.category,
          description: [va.make, va.model, va.color].filter(Boolean).join(" "),
          driverName: va.driverName,
          entry: `${formatSiteDateTime(va.entryAt, tz)} · ${va.entryCheckpoint.name} · registró ${va.entryUser.name}`,
          stay: formatDuration(Date.now() - va.entryAt.getTime()),
          parkingSpot: va.parkingSpot,
          photoUrl: photos.get(va.id)?.VEHICLE_PHOTO ?? null,
        }}
        occupants={va.occupants.map((o) => ({
          id: o.id,
          name: o.fullNameSnapshot,
          type: PERSON_TYPE[o.personType] ?? o.personType,
          // Solo pueden salir con el vehículo quienes no tienen gafete ni pertenencias que verificar
          closable: !o.badgeId && o.items.length === 0,
          reason: o.badgeId ? `gafete ${o.badge?.folio}` : o.items.length ? "pertenencias declaradas" : null,
        }))}
        blockedMessage={va.status !== "OPEN" ? `Este registro está ${ACCESS_STATUS[va.status]?.toLowerCase()}; no admite salida.` : null}
      />
    </div>
  );
}
