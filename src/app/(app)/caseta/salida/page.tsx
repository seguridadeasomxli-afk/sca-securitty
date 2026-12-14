import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can, requirePagePermission } from "@/lib/auth/session";
import { insideNow } from "@/lib/access/queries";
import { cargoInside } from "@/lib/cargo/queries";
import { vehiclesInside } from "@/lib/vehicles/queries";
import { cn } from "@/lib/utils";
import { currentCheckpoint } from "../checkpoint";
import { CargoList } from "../carga/cargo-list";
import { InsideList } from "../inside-list";
import { VehicleList } from "../vehicle-list";

export const dynamic = "force-dynamic";

type Tab = "personas" | "vehiculos" | "carga";

export default async function SalidaPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string }> }) {
  const user = await requirePagePermission("inside.view");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { q, tipo } = await searchParams;

  const tabs: { key: Tab; label: string; allowed: boolean }[] = [
    { key: "personas", label: "Personas", allowed: can(user, "access.exit.create") },
    { key: "vehiculos", label: "Vehículos", allowed: can(user, "vehicle.entry.create") },
    { key: "carga", label: "Carga", allowed: can(user, "cargo.entry.create") },
  ];
  const allowed = tabs.filter((t) => t.allowed);
  if (!allowed.length) redirect("/caseta");
  const preferred: Tab = checkpoint.modality === "LIGHT_VEHICLE" ? "vehiculos" : checkpoint.modality === "HEAVY_CARGO" ? "carga" : "personas";
  const tab = allowed.find((t) => t.key === tipo)?.key ?? allowed.find((t) => t.key === preferred)?.key ?? allowed[0]!.key;
  const tz = checkpoint.site.timezone;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Registrar salida</h1>
          <p className="text-sm text-muted-foreground">Busca o escanea en la pantalla principal. Empleados: salida rápida escaneando su gafete.</p>
        </div>
      </div>
      {allowed.length > 1 && (
        <nav className="grid gap-2" style={{ gridTemplateColumns: `repeat(${allowed.length}, minmax(0, 1fr))` }} aria-label="Tipo de salida">
          {allowed.map((t) => (
            <Link
              key={t.key}
              href={`/caseta/salida?tipo=${t.key}`}
              aria-current={tab === t.key ? "page" : undefined}
              className={cn("flex h-12 items-center justify-center rounded-lg border-2 text-base font-semibold", tab === t.key ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}
      <form className="flex gap-2">
        <input type="hidden" name="tipo" value={tab} />
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            name="q"
            defaultValue={q}
            autoFocus
            placeholder={
              tab === "personas"
                ? "Nombre, empresa, folio de gafete, nº de empleado o identificación"
                : tab === "vehiculos"
                  ? "Placas, conductor o marca"
                  : "Económico, placas, remolque, contenedor, embarque o chofer"
            }
            className="h-14 pl-12 text-lg"
            autoComplete="off"
          />
        </div>
        <Button size="lg" className="h-14">
          Buscar
        </Button>
      </form>
      {tab === "personas" && <InsideList rows={await insideNow(checkpoint.siteId, { q, take: 60 })} timezone={tz} linkBase="/caseta/salida" />}
      {tab === "vehiculos" && (
        <>
          <VehicleList rows={await vehiclesInside(checkpoint.siteId, { q, take: 60 })} timezone={tz} linkBase="/caseta/vehiculo/salida" />
          <p className="text-sm text-muted-foreground">
            ¿Regresa un utilitario de la empresa?{" "}
            <Link href="/caseta/vehiculo" className="font-semibold text-primary underline">
              Registrar regreso de utilitario
            </Link>
          </p>
        </>
      )}
      {tab === "carga" && <CargoList rows={await cargoInside(checkpoint.siteId, { q })} timezone={tz} />}
    </div>
  );
}
