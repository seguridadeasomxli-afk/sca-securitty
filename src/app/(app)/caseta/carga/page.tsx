import Link from "next/link";
import { ArrowLeft, Container, Megaphone, Search, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LiveRefresh } from "@/components/app/live-refresh";
import { enRouteCalls } from "@/lib/pension/queries";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoCounts, cargoInside } from "@/lib/cargo/queries";
import { casetaContext } from "../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { CargoList } from "./cargo-list";

export const dynamic = "force-dynamic";

export default async function CargaPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePagePermission("cargo.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.any("cargo")) return <ModuleOff title="Carga no disponible" reason={cfg.reason("cargo.entry")} />;
  const { q } = await searchParams;
  const [rows, counts, enRoute] = await Promise.all([cargoInside(checkpoint.siteId, { q }), cargoCounts(checkpoint.siteId), cfg.on("cargo.entry") ? enRouteCalls(checkpoint.siteId) : []]);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <h1 className="text-2xl font-bold">Transporte de carga</h1>
        <span className="ml-auto">
          <LiveRefresh siteId={checkpoint.siteId} entityTypes={["DockCall", "CargoAccess"]} />
        </span>
      </div>
      {enRoute.length > 0 && (
        <section className="space-y-2" data-testid="cargo-en-route">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Megaphone className="size-5" /> En camino desde el patio pensión ({enRoute.length})
          </h2>
          <ul className="space-y-2">
            {enRoute.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/caseta/carga/entrada?llamada=${c.id}`}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4 hover:bg-accent ${c.priority === "URGENT" ? "border-destructive bg-destructive/10" : "border-warning bg-warning/10"}`}
                >
                  <span>
                    <span className="block text-lg font-bold">
                      {c.tractorEconomic ? `${c.tractorEconomic} · ${c.tractorPlate}` : `Remolque ${c.trailerEconomic} (con tracto de yarda)`}
                      {c.tractorEconomic && c.trailerEconomic && <span className="font-normal"> · remolque {c.trailerEconomic}</span>}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {c.carrierSnapshot} · salió hace {c.minutes} min
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-lg font-bold">
                    {c.dock}
                    {c.priority === "URGENT" && <Badge variant="destructive">Urgente</Badge>}
                    <span className="text-sm font-semibold underline">Registrar entrada</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {cfg.on("cargo.entry") && <Link href="/caseta/carga/entrada" className="flex items-center gap-4 rounded-xl bg-success p-6 text-success-foreground shadow-sm">
          <Truck className="size-12 shrink-0" />
          <span>
            <span className="block text-xl font-bold">Entrada de unidad</span>
            <span className="text-sm opacity-90">Chofer, tracto, remolque, sellos e inspección</span>
          </span>
        </Link>}
        {cfg.on("cargo.yard") && <Link href="/caseta/patio" className="flex items-center gap-4 rounded-xl border-2 bg-card p-6 hover:border-primary">
          <Container className="size-12 shrink-0 text-primary" />
          <span>
            <span className="block text-xl font-bold">Patio: {counts.yard} remolques</span>
            <span className="text-sm text-muted-foreground">Inventario con tiempo de permanencia</span>
          </span>
        </Link>}
      </div>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          Unidades dentro: {counts.units}
          {counts.blocked > 0 && <span className="ml-2 text-destructive">· {counts.blocked} con salida bloqueada</span>}
        </h2>
        <form className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input name="q" defaultValue={q} placeholder="Económico, placas, remolque, contenedor, embarque o chofer" className="h-12 pl-12 text-base" autoComplete="off" />
          </div>
          <Button size="lg" className="h-12">
            Buscar
          </Button>
        </form>
        <CargoList rows={rows} timezone={checkpoint.site.timezone} />
      </section>
    </div>
  );
}
