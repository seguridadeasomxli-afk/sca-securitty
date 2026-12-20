import Link from "next/link";
import { ArrowLeft, Lock, Megaphone, ParkingSquare, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can, requirePagePermission } from "@/lib/auth/session";
import { pensionCalls, pensionCounts, pensionInventory } from "@/lib/pension/queries";
import { DOCK_CALL_STATUS, PENSION_KIND } from "@/lib/labels";
import { formatDuration, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { casetaContext } from "../config";
import { CallsPanel } from "./calls-panel";
import { ModuleOff } from "@/components/caseta/module-off";
import { LiveRefresh } from "@/components/app/live-refresh";

export const dynamic = "force-dynamic";

export default async function PensionPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePagePermission("pension.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.any("pension")) return <ModuleOff title="Patio pensión no disponible" reason={cfg.reason("pension.entry")} />;
  const { q } = await searchParams;
  const callsOn = cfg.on("pension.calls");
  const [rows, counts, calls] = await Promise.all([pensionInventory(checkpoint.siteId, { q }), pensionCounts(checkpoint.siteId), callsOn ? pensionCalls(checkpoint.siteId) : []]);
  const tz = checkpoint.site.timezone;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <h1 className="text-2xl font-bold">Patio pensión · {checkpoint.site.name}</h1>
        <span className="ml-auto">
          <LiveRefresh siteId={checkpoint.siteId} entityTypes={["PensionStay", "DockCall"]} />
        </span>
      </div>
      {callsOn && <CallsPanel checkpointId={checkpoint.id} calls={calls} canAttend={can(user, "dockcall.attend")} />}
      {cfg.on("pension.entry") && (
        <Link href="/caseta/pension/llegada" data-testid="pension-arrival" className="flex items-center gap-4 rounded-xl bg-success p-6 text-success-foreground shadow-sm">
          <ParkingSquare className="size-12 shrink-0" />
          <span>
            <span className="block text-xl font-bold">Registrar llegada</span>
            <span className="text-sm opacity-90">Operador, unidad o remolque solo, y sellos con foto</span>
          </span>
        </Link>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">
          En espera: {counts.waiting}
          {counts.called > 0 && <span className="ml-2 text-warning-foreground">· {counts.called} llamada(s) a andén</span>}
        </h2>
        <form className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input name="q" defaultValue={q} placeholder="Económico, placas, remolque, contenedor, embarque u operador" className="h-12 pl-12 text-base" autoComplete="off" />
          </div>
          <Button size="lg" className="h-12">
            Buscar
          </Button>
        </form>
        {rows.length === 0 ? (
          <p className="rounded-lg border p-6 text-center text-muted-foreground">{q ? "Sin coincidencias en el patio pensión." : "No hay unidades en el patio pensión."}</p>
        ) : (
          <ul className="space-y-2" data-testid="pension-list">
            {rows.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/caseta/pension/${r.id}`}
                  className={cn(
                    "flex items-center gap-4 rounded-lg border-l-8 bg-card p-3 shadow-sm hover:bg-accent",
                    r.call?.priority === "URGENT" ? "border-l-destructive" : r.call ? "border-l-warning" : "border-l-success",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-lg font-bold">
                      {r.tractorEconomic ? `${r.tractorEconomic} · ${r.tractorPlate}` : `Remolque ${r.trailerEconomic}`}
                      {r.tractorEconomic && r.trailerEconomic && <span className="font-normal text-muted-foreground"> · remolque {r.trailerEconomic}</span>}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">
                      {PENSION_KIND[r.kind]} · {r.carrier} · {r.movement} · {r.loaded ? "Cargada" : "Vacía"}
                      {r.shipmentCode && ` · ${r.shipmentCode}`}
                      {r.location && ` · cajón ${r.location}`}
                    </p>
                    {r.call && (
                      <p className="mt-1 flex items-center gap-1 text-sm font-semibold">
                        <Megaphone className="size-4" /> {r.call.dock} · {DOCK_CALL_STATUS[r.call.status]}
                        {r.call.priority === "URGENT" && <Badge variant="destructive">Urgente</Badge>}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right text-sm">
                    <p className="font-semibold tabular-nums">{formatDuration(r.minutes * 60_000)}</p>
                    <p className="text-muted-foreground">desde {formatSiteTime(r.arrivedAt, tz)}</p>
                    {r.sealCount > 0 && (
                      <p className="flex items-center justify-end gap-1 text-muted-foreground">
                        <Lock className="size-3" /> {r.sealCount} sello(s)
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
