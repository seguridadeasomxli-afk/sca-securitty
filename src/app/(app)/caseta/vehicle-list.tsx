import Link from "next/link";
import { Car } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { VehicleInsideRow } from "@/lib/vehicles/queries";
import { VEHICLE_CATEGORY } from "@/lib/labels";
import { formatDuration, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";

/** Vehículos ligeros dentro con semáforo de permanencia. */
export function VehicleList({ rows, timezone, linkBase }: { rows: VehicleInsideRow[]; timezone: string; linkBase?: string }) {
  if (rows.length === 0) return <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay vehículos dentro con ese filtro.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const body = (
          <div className={cn("flex items-center gap-4 rounded-lg border-l-8 bg-card p-3 shadow-sm", r.level === "over" ? "border-l-destructive" : r.level === "warn" ? "border-l-warning" : "border-l-success")}>
            {r.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.photoUrl} alt="" className="h-14 w-20 shrink-0 rounded-md object-cover" />
            ) : (
              <div className="flex h-14 w-20 shrink-0 items-center justify-center rounded-md bg-muted">
                <Car className="size-7 text-muted-foreground" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-bold tracking-wider">{r.plate}</span>
                <Badge variant="secondary">{VEHICLE_CATEGORY[r.category] ?? r.category}</Badge>
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {r.description} · {r.driverName}
                {r.occupantNames.length > 1 ? ` +${r.occupantNames.length - 1}` : ""}
                {r.parkingSpot ? ` · cajón ${r.parkingSpot}` : ""}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-semibold tabular-nums">{formatDuration(r.minutes * 60_000)}</p>
              <p className="text-xs text-muted-foreground">desde {formatSiteTime(r.entryAt, timezone)}</p>
            </div>
          </div>
        );
        return <li key={r.id}>{linkBase ? <Link href={`${linkBase}/${r.id}`}>{body}</Link> : body}</li>;
      })}
    </ul>
  );
}
