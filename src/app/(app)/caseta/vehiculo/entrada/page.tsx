import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { requirePagePermission } from "@/lib/auth/session";
import { currentCheckpoint } from "../../checkpoint";
import { VehicleEntryForm, type VehiclePrefill } from "./vehicle-entry-form";

export const dynamic = "force-dynamic";

const CATEGORY_BY_PERSON: Record<string, VehiclePrefill["category"]> = { VISITOR: "VISITOR", SUPPLIER: "SUPPLIER", CONTRACTOR: "CONTRACTOR", EMPLOYEE: "EMPLOYEE" };

export default async function VehicleEntryPage({ searchParams }: { searchParams: Promise<{ placa?: string; registro?: string }> }) {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { placa, registro } = await searchParams;
  const prefill: VehiclePrefill = { plate: placa?.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) };
  // Desde la confirmación de una entrada de persona: esa persona conduce
  if (registro) {
    const r = await prisma.accessRecord.findFirst({ where: { id: registro, siteId: checkpoint.siteId, status: "OPEN", deletedAt: null } });
    if (r) {
      prefill.driver = { kind: "record", value: r.id, label: r.fullNameSnapshot };
      prefill.category = CATEGORY_BY_PERSON[r.personType];
    }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/vehiculo" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Vehículos
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Entrada de vehículo</h1>
          <p className="text-sm text-muted-foreground">{checkpoint.name} · {checkpoint.site.name}</p>
        </div>
      </div>
      <VehicleEntryForm checkpointId={checkpoint.id} prefill={prefill} />
    </div>
  );
}
