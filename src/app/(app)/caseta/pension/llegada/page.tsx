import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoFormOptions } from "@/lib/cargo/queries";
import { casetaContext } from "../../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { PensionArrivalForm } from "./arrival-form";

export const dynamic = "force-dynamic";

export default async function PensionArrivalPage() {
  const user = await requirePagePermission("pension.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("pension.entry")) return <ModuleOff title="Llegada a patio pensión no disponible" reason={cfg.reason("pension.entry")} back="/caseta" />;
  const options = await cargoFormOptions(checkpoint.siteId, checkpoint.id);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/pension" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Patio pensión
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Llegada al patio pensión</h1>
          <p className="text-sm text-muted-foreground">
            {checkpoint.name} · {checkpoint.site.name}
          </p>
        </div>
      </div>
      <PensionArrivalForm checkpointId={checkpoint.id} options={options} sealsEnabled={cfg.on("pension.seals")} />
    </div>
  );
}
