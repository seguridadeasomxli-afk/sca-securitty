import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Car, CornerDownLeft, CornerUpRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { requirePagePermission } from "@/lib/auth/session";
import { openUtilityTrips } from "@/lib/vehicles/queries";
import { fuelLabel } from "@/lib/labels";
import { formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { currentCheckpoint } from "../checkpoint";

export const dynamic = "force-dynamic";

export default async function VehiculoPage() {
  const user = await requirePagePermission("vehicle.entry.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const trips = await openUtilityTrips(checkpoint.siteId);
  const tz = checkpoint.site.timezone;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <h1 className="text-2xl font-bold">Vehículos</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/caseta/vehiculo/entrada" className="flex items-center gap-4 rounded-xl border-2 bg-card p-6 transition-colors hover:border-primary">
          <Car className="size-12 shrink-0 text-primary" />
          <span>
            <span className="block text-xl font-bold">Entrada de vehículo</span>
            <span className="text-sm text-muted-foreground">Empleados, visitantes, proveedores y contratistas</span>
          </span>
        </Link>
        <Link href="/caseta/utilitario/salida" className="flex items-center gap-4 rounded-xl border-2 bg-card p-6 transition-colors hover:border-primary">
          <CornerUpRight className="size-12 shrink-0 text-primary" />
          <span>
            <span className="block text-xl font-bold">Salida de utilitario</span>
            <span className="text-sm text-muted-foreground">Kilometraje, combustible, destino y responsable</span>
          </span>
        </Link>
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CornerDownLeft className="size-5" /> Regreso de utilitario · fuera ahora: {trips.length}
        </h2>
        {trips.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay utilitarios fuera.</p>
        ) : (
          <ul className="space-y-2">
            {trips.map((t) => (
              <li key={t.id}>
                <Link href={`/caseta/utilitario/regreso/${t.id}`} className={cn("flex flex-wrap items-center gap-3 rounded-lg border-2 bg-card p-4 hover:border-primary", t.overdue && "border-destructive")}>
                  <span className="text-lg font-bold">{t.vehicle}</span>
                  <span className="flex-1 text-sm text-muted-foreground">
                    {t.responsible} · {t.destination} · salió {formatSiteTime(t.departedAt, tz)} · {t.odometerOut.toLocaleString("es-MX")} km · {fuelLabel(t.fuelOut)}
                  </span>
                  {t.expectedReturnAt && (
                    <Badge variant={t.overdue ? "destructive" : "secondary"}>
                      {t.overdue ? "Vencido · " : "Regresa "}
                      {formatSiteTime(t.expectedReturnAt, tz)}
                    </Badge>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
