import Link from "next/link";
import { Lock, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { CargoInsideRow } from "@/lib/cargo/queries";
import { formatDuration, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";

const DOCK_STAGE: Record<CargoInsideRow["dockStage"], string> = {
  none: "Sin andén",
  assigned: "Andén asignado",
  at_dock: "En andén",
  released: "Liberada de andén",
};

/** Unidades de carga dentro con semáforo de permanencia y estado de andén. */
export function CargoList({ rows, timezone, linkBase = "/caseta/carga" }: { rows: CargoInsideRow[]; timezone: string; linkBase?: string }) {
  if (rows.length === 0) return <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay unidades de carga dentro con ese filtro.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.id}>
          <Link
            href={`${linkBase}/${r.id}`}
            className={cn(
              "flex items-center gap-4 rounded-lg border-l-8 bg-card p-3 shadow-sm",
              r.status === "EXIT_BLOCKED" ? "border-l-destructive ring-2 ring-destructive" : r.level === "over" ? "border-l-destructive" : r.level === "warn" ? "border-l-warning" : "border-l-success",
            )}
          >
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-muted">
              {r.status === "EXIT_BLOCKED" ? <Lock className="size-7 text-destructive" /> : <Truck className="size-7 text-muted-foreground" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold">{r.tractorEconomic ?? r.tractorPlate}</span>
                <span className="text-sm text-muted-foreground">{r.tractorPlate}</span>
                {r.trailerEconomic && <Badge variant="secondary">Remolque {r.trailerEconomic}</Badge>}
                {r.status === "EXIT_BLOCKED" && <Badge variant="destructive">Salida bloqueada</Badge>}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {r.carrier} · {r.driverName} · {r.movement} · {r.operation}
                {r.shipmentCode ? ` · ${r.shipmentCode}` : ""}
              </p>
              <p className="text-xs">
                {DOCK_STAGE[r.dockStage]}
                {r.dock ? `: ${r.dock}` : ""}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-semibold tabular-nums">{formatDuration(r.minutes * 60_000)}</p>
              <p className="text-xs text-muted-foreground">desde {formatSiteTime(r.entryAt, timezone)}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
