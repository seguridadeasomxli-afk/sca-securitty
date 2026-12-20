import Link from "next/link";
import { ArrowLeftRight, Car, ClipboardList, Clock, Container, Handshake, Lock, LogIn, LogOut, ParkingSquare, Siren, Truck, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { can, requirePagePermission } from "@/lib/auth/session";
import { insideCounts, recentMovements } from "@/lib/access/queries";
import { cargoCounts } from "@/lib/cargo/queries";
import { PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { vehicleCounts } from "@/lib/vehicles/queries";
import { formatSiteTime, timeZoneAbbreviation } from "@/lib/time";
import { cn } from "@/lib/utils";
import { currentCheckpoint } from "./checkpoint";
import { CheckpointPicker } from "./checkpoint-picker";
import { ScanBar } from "./scan-bar";
import { casetaConfig } from "./config";

export const dynamic = "force-dynamic";

export default async function CasetaPage({ searchParams }: { searchParams: Promise<{ elegir?: string }> }) {
  const user = await requirePagePermission("inside.view");
  const { elegir } = await searchParams;
  const { checkpoint, all } = await currentCheckpoint(user);

  if (!checkpoint || elegir) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Elige la caseta" description="Este dispositivo recordará la caseta seleccionada." />
        <CheckpointPicker options={all.map((c) => ({ id: c.id, name: c.name, modality: c.modality, siteName: c.site.name }))} />
      </div>
    );
  }

  const site = checkpoint.site;
  const canEnter = can(user, "access.entry.create");
  const canExit = can(user, "access.exit.create");
  const canVehicle = can(user, "vehicle.entry.create");
  const canCargo = can(user, "cargo.entry.create");
  const canPension = can(user, "pension.entry.create");
  // Configuración de módulos: lo desactivado no se muestra (el servidor tampoco lo acepta)
  const cfg = await casetaConfig(user, checkpoint);
  const vehicleOn = cfg.any("light_vehicle.entry") || cfg.on("utility.departure") || cfg.on("utility.return");
  const cargoOn = cfg.any("cargo");
  const pensionOn = cfg.any("pension");
  const musterOn = can(user, "muster.run") && cfg.on("monitor.muster");
  const logOn = can(user, "shift.log") && (cfg.on("shift_log.create") || cfg.on("shift_log.view"));
  const handoverOn = can(user, "shift.handover") && cfg.on("shift.handover.give");
  const [counts, recent, vCounts, cCounts] = await Promise.all([
    insideCounts(site.id),
    recentMovements(checkpoint.id),
    vehicleCounts(site.id),
    cargoCounts(site.id),
  ]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const vTotal = Object.values(vCounts).reduce((a, b) => a + b, 0);
  const now = new Date();

  // module=false: desactivado en la configuración → no se muestra; enabled=false: sin permiso → atenuado
  const actions = [
    { href: "/caseta/entrada", label: "Entrada persona", icon: LogIn, enabled: canEnter, module: cfg.any("pedestrian.entry") || !canEnter, tone: "bg-success text-success-foreground", testId: "tile-pedestrian" },
    { href: "/caseta/vehiculo", label: "Entrada vehículo", icon: Car, enabled: canVehicle, module: vehicleOn || !canVehicle, tone: "bg-primary text-primary-foreground", testId: "tile-vehicle" },
    { href: "/caseta/carga", label: "Entrada carga", icon: Truck, enabled: canCargo, module: cargoOn || !canCargo, tone: "bg-warning text-warning-foreground", testId: "tile-cargo" },
    // Patio pensión (D-064): solo en la caseta donde el módulo está activo
    { href: "/caseta/pension", label: "Patio pensión", icon: ParkingSquare, enabled: canPension, module: pensionOn && canPension, tone: "bg-primary text-primary-foreground", testId: "tile-pension" },
    // Las salidas siguen disponibles: cierran lo que ya está dentro (closesOpen)
    { href: "/caseta/salida", label: "Registrar salida", icon: LogOut, enabled: canExit || canVehicle || canCargo, module: true, tone: "bg-destructive text-destructive-foreground", testId: "tile-exit" },
  ].filter((a) => a.module);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{checkpoint.name}</h1>
          <p className="text-muted-foreground">
            {site.name} · {formatSiteTime(now, site.timezone)} ({timeZoneAbbreviation(now, site.timezone)})
          </p>
        </div>
        {all.length > 1 && (
          <Link href="/caseta?elegir=1" className={buttonVariants({ variant: "outline" })}>
            <ArrowLeftRight /> Cambiar caseta
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        {actions.map((a) =>
          a.enabled ? (
            <Link key={a.label} href={a.href} data-testid={a.testId} className={cn("flex h-32 flex-col items-center justify-center gap-2 rounded-xl text-xl font-bold shadow-sm transition-transform active:scale-[0.98]", a.tone)}>
              <a.icon className="size-10" />
              {a.label}
            </Link>
          ) : (
            <div key={a.label} aria-disabled className={cn("flex h-32 flex-col items-center justify-center gap-2 rounded-xl text-xl font-bold opacity-50", a.tone)}>
              <a.icon className="size-10" />
              {a.label}
            </div>
          ),
        )}
      </div>

      {(musterOn || logOn || handoverOn) && (
        <div className="flex flex-wrap gap-3">
          {musterOn && (
            <Link href={`/monitor/evacuacion?sitio=${site.id}`} className={cn(buttonVariants({ variant: "destructive", size: "lg" }), "flex-1")} data-testid="caseta-muster">
              <Siren /> Evacuación
            </Link>
          )}
          {logOn && (
            <Link href="/caseta/novedades" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "flex-1")}>
              <ClipboardList /> Novedades del turno
            </Link>
          )}
          {handoverOn && (
            <Link href="/caseta/turno" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "flex-1")}>
              <Handshake /> Entrega de turno
            </Link>
          )}
        </div>
      )}

      <ScanBar checkpointId={checkpoint.id} canEnter={cfg.on("pedestrian.entry.employee")} canExit={canExit} canVisit={cfg.on("visits.qr")} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-5" /> Dentro ahora: {total}
            </CardTitle>
            <Link href="/caseta/dentro" className="text-sm font-medium text-primary hover:underline">
              Ver lista
            </Link>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            {["EMPLOYEE", "VISITOR", "CONTRACTOR", "SUPPLIER", "DRIVER"].map((t) => (
              <Link key={t} href={`/caseta/dentro?tipo=${t}`} className="flex items-center justify-between rounded-md border px-3 py-2 hover:bg-accent">
                <span className="text-sm">{PERSON_TYPE[t]}</span>
                <span className="text-lg font-bold">{counts[t] ?? 0}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        {(canVehicle || canCargo) && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Car className="size-5" /> Vehículos y carga
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">
              {canVehicle && (
                <Link href="/caseta/salida?tipo=vehiculos" className="col-span-2 flex items-center justify-between rounded-md border px-3 py-2 hover:bg-accent">
                  <span className="text-sm">
                    Vehículos ligeros
                    {vTotal > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        {Object.entries(vCounts)
                          .map(([k, n]) => `${VEHICLE_CATEGORY[k] ?? k}: ${n}`)
                          .join(" · ")}
                      </span>
                    )}
                  </span>
                  <span className="text-lg font-bold">{vTotal}</span>
                </Link>
              )}
              {canCargo && cargoOn && (
                <>
                  <Link href="/caseta/carga" className="flex items-center justify-between rounded-md border px-3 py-2 hover:bg-accent">
                    <span className="flex items-center gap-1 text-sm">
                      <Truck className="size-4" /> Unidades de carga
                    </span>
                    <span className="text-lg font-bold">{cCounts.units}</span>
                  </Link>
                  {cfg.on("cargo.yard") && <Link href="/caseta/patio" className="flex items-center justify-between rounded-md border px-3 py-2 hover:bg-accent">
                    <span className="flex items-center gap-1 text-sm">
                      <Container className="size-4" /> Remolques en patio
                    </span>
                    <span className="text-lg font-bold">{cCounts.yard}</span>
                  </Link>}
                  {cCounts.blocked > 0 && (
                    <Link
                      href="/caseta/salida?tipo=carga"
                      className="col-span-2 flex items-center justify-between rounded-md border-2 border-destructive bg-destructive/10 px-3 py-2 font-semibold text-destructive"
                    >
                      <span className="flex items-center gap-1 text-sm">
                        <Lock className="size-4" /> Salidas bloqueadas por sellos/inspección
                      </span>
                      <span className="text-lg">{cCounts.blocked}</span>
                    </Link>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-5" /> Últimos movimientos en esta caseta
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin movimientos todavía.</p>
            ) : (
              <ul className="divide-y">
                {recent.map((m) => (
                  <li key={m.id + m.kind} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="truncate">
                      <Badge variant={m.status === "DENIED" ? "destructive" : m.kind === "entry" ? "success" : "secondary"} className="mr-2">
                        {m.status === "DENIED" ? "Negado" : m.kind === "entry" ? "Entrada" : "Salida"}
                      </Badge>
                      {m.name}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatSiteTime(m.at, site.timezone)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
