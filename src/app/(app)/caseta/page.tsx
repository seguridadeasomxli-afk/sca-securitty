import Link from "next/link";
import { ArrowLeftRight, Car, Clock, LogIn, LogOut, Truck, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { can, requirePagePermission } from "@/lib/auth/session";
import { insideCounts, recentMovements } from "@/lib/access/queries";
import { PERSON_TYPE } from "@/lib/labels";
import { formatSiteTime, timeZoneAbbreviation } from "@/lib/time";
import { cn } from "@/lib/utils";
import { currentCheckpoint } from "./checkpoint";
import { CheckpointPicker } from "./checkpoint-picker";
import { ScanBar } from "./scan-bar";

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
  const [counts, recent] = await Promise.all([insideCounts(site.id), recentMovements(checkpoint.id)]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const now = new Date();
  const canEnter = can(user, "access.entry.create");
  const canExit = can(user, "access.exit.create");
  const canVehicle = can(user, "vehicle.entry.create");

  const actions = [
    { href: "/caseta/entrada", label: "Entrada persona", icon: LogIn, enabled: canEnter, tone: "bg-success text-success-foreground" },
    { href: "/caseta/vehiculo", label: "Entrada vehículo", icon: Car, enabled: canVehicle, tone: "bg-primary text-primary-foreground" },
    { href: "#", label: "Entrada carga", icon: Truck, enabled: false, tone: "bg-secondary text-secondary-foreground", soon: true },
    { href: "/caseta/salida", label: "Registrar salida", icon: LogOut, enabled: canExit || canVehicle, tone: "bg-destructive text-destructive-foreground" },
  ];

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
            <Link key={a.label} href={a.href} className={cn("flex h-32 flex-col items-center justify-center gap-2 rounded-xl text-xl font-bold shadow-sm transition-transform active:scale-[0.98]", a.tone)}>
              <a.icon className="size-10" />
              {a.label}
            </Link>
          ) : (
            <div key={a.label} aria-disabled className={cn("flex h-32 flex-col items-center justify-center gap-2 rounded-xl text-xl font-bold opacity-50", a.tone)}>
              <a.icon className="size-10" />
              {a.label}
              {a.soon && <span className="text-xs font-medium">Disponible en la Fase 3</span>}
            </div>
          ),
        )}
      </div>

      <ScanBar checkpointId={checkpoint.id} canEnter={canEnter} canExit={canExit} />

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
