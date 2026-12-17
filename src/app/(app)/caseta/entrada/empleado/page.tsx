import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { ModuleOff } from "@/components/caseta/module-off";
import { casetaContext } from "../../config";
import { EmployeeEntry } from "./employee-entry";

export default async function EmployeeEntryPage() {
  const user = await requirePagePermission("access.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("pedestrian.entry.employee")) return <ModuleOff title="Entrada de empleado no disponible" reason={cfg.reason("pedestrian.entry.employee")} back="/caseta/entrada" />;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/entrada" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Atrás
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Entrada de empleado</h1>
          <p className="text-sm text-muted-foreground">{checkpoint.name} · {checkpoint.site.name}</p>
        </div>
      </div>
      <EmployeeEntry checkpointId={checkpoint.id} />
    </div>
  );
}
