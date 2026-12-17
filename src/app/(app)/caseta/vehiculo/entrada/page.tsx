import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { prisma } from "@/lib/db";
import { requirePagePermission } from "@/lib/auth/session";
import { ModuleOff } from "@/components/caseta/module-off";
import { casetaContext } from "../../config";
import { customFieldsForForm } from "@/lib/custom-fields/service";
import { VehicleEntryForm, type VehiclePrefill } from "./vehicle-entry-form";

export const dynamic = "force-dynamic";

const CATEGORY_BY_PERSON: Record<string, VehiclePrefill["category"]> = { VISITOR: "VISITOR", SUPPLIER: "SUPPLIER", CONTRACTOR: "CONTRACTOR", EMPLOYEE: "EMPLOYEE" };

export default async function VehicleEntryPage({ searchParams }: { searchParams: Promise<{ placa?: string; registro?: string }> }) {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  const categories = (["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR"] as const).filter((c) => cfg.on(`light_vehicle.entry.${c.toLowerCase()}`));
  if (categories.length === 0) return <ModuleOff title="Entrada de vehículo no disponible" reason={cfg.reason("light_vehicle.entry.employee")} back="/caseta/vehiculo" />;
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
      <VehicleEntryForm checkpointId={checkpoint.id} prefill={prefill} categories={[...categories]} customFields={await customFieldsForForm("VEHICLE_ACCESS", { siteId: checkpoint.siteId, checkpointId: checkpoint.id })} />
    </div>
  );
}
