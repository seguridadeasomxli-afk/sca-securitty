import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoFormOptions } from "@/lib/cargo/queries";
import { casetaContext } from "../../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { CargoEntryForm } from "./cargo-entry-form";
import { customFieldsForForm } from "@/lib/custom-fields/service";
import { callPrefill } from "@/lib/pension/queries";

export const dynamic = "force-dynamic";

export default async function CargoEntryPage({ searchParams }: { searchParams: Promise<{ llamada?: string }> }) {
  const user = await requirePagePermission("cargo.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("cargo.entry")) return <ModuleOff title="Entrada de carga no disponible" reason={cfg.reason("cargo.entry")} back="/caseta/carga" />;
  const place = { siteId: checkpoint.siteId, checkpointId: checkpoint.id };
  const { llamada } = await searchParams;
  const [options, customFields, prefill] = await Promise.all([
    cargoFormOptions(checkpoint.siteId, checkpoint.id),
    customFieldsForForm("CARGO_ACCESS", place),
    llamada ? callPrefill(checkpoint.siteId, llamada.slice(0, 40)) : null,
  ]);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/carga" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Carga
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Entrada de transporte de carga</h1>
          <p className="text-sm text-muted-foreground">{checkpoint.name} · {checkpoint.site.name}</p>
        </div>
      </div>
      <CargoEntryForm key={prefill?.dockCallId ?? "nueva"} checkpointId={checkpoint.id} options={options} customFields={customFields} prefill={prefill} />
    </div>
  );
}
