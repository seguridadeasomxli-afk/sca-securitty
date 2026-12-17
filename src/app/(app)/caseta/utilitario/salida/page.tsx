import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { lastOdometer, utilityVehicles } from "@/lib/vehicles/queries";
import { casetaContext } from "../../config";
import { customFieldsForForm } from "@/lib/custom-fields/service";
import { ModuleOff } from "@/components/caseta/module-off";
import { UtilityDepartureForm } from "./utility-departure-form";

export const dynamic = "force-dynamic";

export default async function UtilityDeparturePage({ searchParams }: { searchParams: Promise<{ vehiculo?: string }> }) {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("utility.departure")) return <ModuleOff title="Salida de utilitario no disponible" reason={cfg.reason("utility.departure")} back="/caseta/vehiculo" />;
  const { vehiculo } = await searchParams;
  const vehicles = await utilityVehicles(checkpoint.site.code);
  const odometers = Object.fromEntries(await Promise.all(vehicles.map(async (v) => [v.id, await lastOdometer(v.id)] as const)));
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/vehiculo" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Vehículos
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Salida de utilitario</h1>
          <p className="text-sm text-muted-foreground">{checkpoint.name} · {checkpoint.site.name}</p>
        </div>
      </div>
      <UtilityDepartureForm checkpointId={checkpoint.id} vehicles={vehicles} odometers={odometers} initialVehicleId={vehicles.find((v) => v.id === vehiculo && !v.out)?.id ?? null} customFields={await customFieldsForForm("UTILITY_TRIP", { siteId: checkpoint.siteId, checkpointId: checkpoint.id })} />
    </div>
  );
}
