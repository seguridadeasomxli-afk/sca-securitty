import Link from "next/link";
import { UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { InsideRow } from "@/lib/access/queries";
import { PERSON_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";

const LEVEL = {
  ok: { cls: "bg-success", label: "Normal" },
  warn: { cls: "bg-warning", label: "Cerca del límite" },
  over: { cls: "bg-destructive", label: "Sobreestancia" },
} as const;

/** Lista de personas dentro con semáforo de permanencia (verde / ámbar / rojo). */
export function InsideList({ rows, timezone, linkBase }: { rows: InsideRow[]; timezone: string; linkBase?: string }) {
  if (rows.length === 0) return <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay personas dentro con ese filtro.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const body = (
          <div className={cn("flex items-center gap-4 rounded-lg border-l-8 bg-card p-3 shadow-sm", r.level === "over" ? "border-l-destructive" : r.level === "warn" ? "border-l-warning" : "border-l-success")}>
            {r.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.photoUrl} alt="" className="size-14 shrink-0 rounded-md object-cover" />
            ) : (
              <div className="flex size-14 shrink-0 items-center justify-center rounded-md bg-muted">
                <UserRound className="size-7 text-muted-foreground" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold">{r.fullName}</p>
              <p className="truncate text-sm text-muted-foreground">
                {PERSON_TYPE[r.personType]}
                {r.employeeNumber ? ` · Nº ${r.employeeNumber}` : ""}
                {r.company ? ` · ${r.company}` : ""}
                {r.host ? ` · Visita a ${r.host}` : ""}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                {r.badgeFolio && <Badge variant="outline">Gafete {r.badgeFolio}</Badge>}
                {r.accessLevel && (
                  <span className="inline-flex items-center gap-1">
                    <span className="size-3 rounded-full border" style={{ backgroundColor: r.accessLevelColor ?? undefined }} />
                    {r.accessLevel}
                  </span>
                )}
                {r.host && !r.hostConfirmed && <Badge variant="warning">Anfitrión sin confirmar</Badge>}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="tabular-nums text-sm">Entró {formatSiteTime(r.entryAt, timezone)}</p>
              <p className="flex items-center justify-end gap-1.5 text-base font-bold tabular-nums">
                <span className={cn("size-3 rounded-full", LEVEL[r.level].cls)} title={LEVEL[r.level].label} />
                {formatDuration(r.minutes * 60_000)}
              </p>
              <p className="text-xs text-muted-foreground">{r.entryCheckpoint}</p>
            </div>
          </div>
        );
        return <li key={r.id}>{linkBase ? <Link href={`${linkBase}/${r.id}`} className="block transition-transform active:scale-[0.99]">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}
