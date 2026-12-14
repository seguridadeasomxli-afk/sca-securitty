import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { requirePagePermission } from "@/lib/auth/session";
import { fuelLabel } from "@/lib/labels";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { isTripOverdue } from "@/lib/vehicles/rules";
import { currentCheckpoint } from "../../../checkpoint";
import { UtilityReturnForm } from "./utility-return-form";

export const dynamic = "force-dynamic";

export default async function UtilityReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { id } = await params;
  const t = await prisma.utilityTrip.findFirst({
    where: { id, siteId: checkpoint.siteId, deletedAt: null },
    include: { vehicle: true, responsibleEmployee: true, departureCheckpoint: true },
  });
  if (!t) notFound();
  const tz = checkpoint.site.timezone;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/vehiculo" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Vehículos
        </Link>
        <h1 className="text-2xl font-bold">Regreso de utilitario</h1>
      </div>
      <UtilityReturnForm
        checkpointId={checkpoint.id}
        trip={{
          id: t.id,
          vehicle: `${t.vehicle.economicNumber ?? ""} · ${t.vehicle.plate}`,
          responsible: t.responsibleEmployee.fullName,
          destination: t.destination,
          departed: `${formatSiteDateTime(t.departedAt, tz)} · ${t.departureCheckpoint.name}`,
          expected: t.expectedReturnAt ? formatSiteTime(t.expectedReturnAt, tz) : null,
          overdue: isTripOverdue(t.expectedReturnAt, new Date()),
          odometerOut: t.odometerOut,
          fuelOut: fuelLabel(t.fuelOut),
        }}
        blockedMessage={t.status !== "OPEN" ? "El regreso de este utilitario ya está registrado." : null}
      />
    </div>
  );
}
