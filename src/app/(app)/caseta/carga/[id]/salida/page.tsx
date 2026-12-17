import Link from "next/link";
import { movementBehavior } from "@/lib/catalogs/values";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { cargoDetail, yardInventory } from "@/lib/cargo/queries";
import { TRAILER_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { expectedExitSeals } from "@/lib/vehicles/rules";
import { casetaContext } from "../../../config";
import { CargoExitForm } from "./cargo-exit-form";

export const dynamic = "force-dynamic";

export default async function CargoExitPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("cargo.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  const { id } = await params;
  const detail = await cargoDetail(id);
  if (!detail || detail.ca.siteId !== checkpoint.siteId) notFound();
  const { ca } = detail;
  const tz = checkpoint.site.timezone;
  // Enganchar un remolque del patio solo con drop & hook activo (configuración de módulos)
  const yard = cfg.on("cargo.yard") ? await yardInventory(checkpoint.siteId) : [];
  const sealNumbers = (phase: string) => ca.seals.filter((s) => s.phase === phase).map((s) => s.number);
  // Solo se informa cuántos sellos se esperan, nunca sus números (el guardia debe leerlos de la caja)
  const expectedSame = expectedExitSeals({
    movement: movementBehavior(ca.movementType),
    loadingSeals: sealNumbers("LOADING"),
    entrySeals: sealNumbers("ENTRY"),
    loadedOnEntry: ca.loadedOnEntry,
    sameTrailer: true,
    hookedTrailerSeals: null,
  });
  const isLoad = movementBehavior(ca.movementType) === "LOAD";
  const remote = ca.releaseAuthorizationId ? detail.authorizations.find((a) => a.id === ca.releaseAuthorizationId) : null;
  const hasTrailer = !!(ca.entryTrailerId || ca.entryTrailerEconomic);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href={`/caseta/carga/${ca.id}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Unidad
        </Link>
        <h1 className="text-2xl font-bold">Salida de carga</h1>
      </div>
      <CargoExitForm
        checkpointId={checkpoint.id}
        unit={{
          id: ca.id,
          title: `Tracto ${ca.tractorEconomic ?? ca.tractorPlate} · placas ${ca.tractorPlate}`,
          subtitle: `${ca.carrierSnapshot} · ${ca.driverName} · ${ca.movementType.name} · ${ca.operationType.name}${ca.shipmentCode ? ` · ${ca.shipmentCode}` : ""}`,
          entry: `Entró ${formatSiteDateTime(ca.entryAt, tz)} (${formatDuration(Date.now() - ca.entryAt.getTime())}) ${ca.loadedOnEntry ? "cargada" : "vacía"}`,
          trailer: hasTrailer ? `${ca.entryTrailerEconomic ?? ""}${ca.entryTrailer ? ` · ${TRAILER_TYPE[ca.entryTrailer.type]}` : ""}` : null,
          status: ca.status,
          blockedReason: ca.blockedReason,
          remoteRelease: remote ? `${remote.grantedBy.name}: ${remote.justification}` : null,
          dock: ca.dock
            ? `${ca.dock.name}${ca.dockReleasedAt ? " · liberada" : ca.dockArrivalAt ? " · en andén (se liberará al salir)" : " · sin llegar a andén"}`
            : null,
          expectedSameCount: expectedSame?.length ?? 0,
          // Una carga terminada sale cargada; una descarga o vacío, vacía
          defaultLoaded: isLoad ? !!ca.dockReleasedAt : movementBehavior(ca.movementType) === "UNLOAD" ? false : ca.loadedOnEntry,
          loadedOnEntry: ca.loadedOnEntry,
          loadPendingSeals: isLoad && !ca.dockReleasedAt,
        }}
        yard={yard.map((y) => ({
          id: y.id,
          label: `${y.economic}${y.plate ? ` · ${y.plate}` : ""}`,
          detail: `${TRAILER_TYPE[y.type] ?? y.type} · ${y.loaded ? "cargado" : "vacío"}${y.carrier ? ` · ${y.carrier}` : ""}${y.location ? ` · ${y.location}` : ""} · ${formatDuration(y.minutes * 60_000)} en patio`,
          loaded: y.loaded,
          sealCount: y.seals.length,
          containerNumber: y.containerNumber,
        }))}
        hasTrailer={hasTrailer}
      />
    </div>
  );
}
