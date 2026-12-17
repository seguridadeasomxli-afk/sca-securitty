import Link from "next/link";
import { movementBehavior } from "@/lib/catalogs/values";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, LogOut, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CargoFacts, InspectionsCard, SealsCard } from "@/components/app/cargo-summary";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoDetail, cargoFormOptions } from "@/lib/cargo/queries";
import { ACCESS_STATUS } from "@/lib/labels";
import { formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";
import { casetaContext } from "../../config";
import { DockPanel } from "./dock-panel";

export const dynamic = "force-dynamic";

export default async function CargoUnitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("cargo.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  const { id } = await params;
  const detail = await cargoDetail(id);
  if (!detail || detail.ca.siteId !== checkpoint.siteId) notFound();
  const { ca } = detail;
  const inside = ca.status === "OPEN" || ca.status === "EXIT_BLOCKED";
  const { docks } = inside ? await cargoFormOptions(checkpoint.siteId) : { docks: [] };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/caseta/carga" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Carga
        </Link>
        <h1 className="text-2xl font-bold">Tracto {ca.tractorEconomic ?? ca.tractorPlate}</h1>
        <Badge variant={ca.status === "OPEN" ? "success" : ca.status === "CLOSED" ? "secondary" : "destructive"}>{ACCESS_STATUS[ca.status]}</Badge>
        {inside && <span className="text-muted-foreground">dentro desde hace {formatDuration(Date.now() - ca.entryAt.getTime())}</span>}
      </div>

      {ca.status === "EXIT_BLOCKED" && (
        <div role="alert" className="flex gap-3 rounded-lg border-2 border-destructive bg-destructive/10 p-4 text-destructive">
          <Lock className="size-6 shrink-0" />
          <div>
            <p className="font-bold">SALIDA BLOQUEADA</p>
            <p className="text-sm">{ca.blockedReason ?? "Discrepancia de sellos o inspección."}</p>
            <p className="mt-1 text-sm">
              {ca.releaseAuthorizationId
                ? "El supervisor ya liberó la salida a distancia: registra la salida normalmente."
                : "Solo un supervisor con justificación puede liberar la salida (en caseta o desde Alertas)."}
            </p>
          </div>
        </div>
      )}

      {inside && (
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/caseta/carga/${ca.id}/salida`}
            className={cn(buttonVariants({ size: "lg", variant: ca.status === "EXIT_BLOCKED" ? "destructive" : "default" }), "h-14 text-lg")}
          >
            <LogOut /> {ca.status === "EXIT_BLOCKED" ? "Salida con liberación de supervisor" : "Registrar salida"}
          </Link>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Datos de la unidad</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row">
          <div className="shrink-0">
            {detail.driverPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={detail.driverPhotoUrl} alt={`Foto de ${ca.driverName}`} className="size-32 rounded-lg object-cover" />
            ) : (
              <div className="flex size-32 items-center justify-center rounded-lg bg-muted">
                <User className="size-10 text-muted-foreground" />
              </div>
            )}
          </div>
          <div className="flex-1">
            <CargoFacts detail={detail} />
          </div>
        </CardContent>
      </Card>

      {inside && cfg.on("cargo.dock") && (
        <DockPanel
          checkpointId={checkpoint.id}
          cargoAccessId={ca.id}
          docks={docks}
          dockId={ca.dockId}
          arrived={!!ca.dockArrivalAt}
          released={!!ca.dockReleasedAt}
          isLoad={movementBehavior(ca.movementType) === "LOAD"}
        />
      )}

      <SealsCard detail={detail} />
      <InspectionsCard detail={detail} />
    </div>
  );
}
