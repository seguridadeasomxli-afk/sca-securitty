"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, FileDown, Loader2, Printer, Search, UserPlus, UserX, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PERSON_TYPE } from "@/lib/labels";
import type { MusterDetail, MusterRow } from "@/lib/muster/queries";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { addLateEntriesAction, checkMusterAction, closeMusterAction } from "../actions";

type Filter = "all" | "PENDING" | "PRESENT" | "MISSING";

export function RollCall({ initial }: { initial: MusterDetail }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [notes, setNotes] = useState("");
  const [closing, setClosing] = useState(false);
  const timer = useRef<number | null>(null);
  const closed = !!data.closedAt;
  const tz = data.site.timezone;

  useEffect(() => setData(initial), [initial]);

  const refresh = useCallback(() => router.refresh(), [router]);

  // Sincronización en vivo: otros dispositivos pasando lista o salidas por caseta.
  useEffect(() => {
    if (closed) return;
    const es = new EventSource(`/api/live?sitios=${data.site.id}`);
    // SEC-015: el servidor cerró el flujo porque la sesión o los permisos cambiaron
    es.addEventListener("revoked", () => {
      es.close();
      window.location.reload();
    });
    es.addEventListener("change", () => {
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        refresh();
      }, 400);
    });
    const poll = window.setInterval(refresh, 30_000);
    return () => {
      es.close();
      window.clearInterval(poll);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [closed, data.site.id, refresh]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (filter !== "all" && r.status !== filter) return false;
      if (!term) return true;
      return [r.name, r.company, r.host, r.badge].some((v) => v?.toLowerCase().includes(term));
    });
  }, [data.rows, q, filter]);

  function mark(row: MusterRow, status: MusterRow["status"]) {
    setError(null);
    setBusy(row.checkId);
    // Actualización optimista
    setData((d) => {
      const next = d.rows.map((r) => (r.checkId === row.checkId ? { ...r, status } : r));
      return { ...d, rows: next, counts: recount(next) };
    });
    void checkMusterAction(data.id, row.checkId, status).then((r) => {
      setBusy(null);
      if (!r.ok) {
        setError(r.error);
        refresh();
      }
    });
  }

  const c = data.counts;
  return (
    <div className="space-y-4" data-testid="muster">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Evacuación · {data.site.name}</h1>
          <p className="text-sm text-muted-foreground">
            Iniciada {formatSiteDateTime(data.startedAt, tz)} por {data.startedBy}
            {closed && ` · cerrada ${formatSiteDateTime(data.closedAt!, tz)}`}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> Imprimir
          </Button>
          <a href={`/api/evacuacion/${data.id}/pdf`} className={buttonVariants({ variant: "outline" })}>
            <FileDown /> PDF
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Counter label="En la lista" value={c.total} testId="muster-total" />
        <Counter label="Presentes" value={c.present} className="text-emerald-600" testId="muster-present" />
        <Counter label="Sin confirmar" value={c.pending} className="text-amber-600" testId="muster-pending" />
        <Counter label="No localizados" value={c.missing} className="text-destructive" testId="muster-missing" />
        <Counter label="Salieron por caseta" value={c.exited} className="text-muted-foreground" />
      </div>

      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm font-medium text-destructive print:hidden">{error}</p>}

      {!closed && data.lateEntries > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500 bg-amber-50 p-3 print:hidden dark:bg-amber-950/30">
          <p className="text-sm font-medium">{data.lateEntries} persona(s) entraron después de iniciar la evacuación.</p>
          <Button
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await addLateEntriesAction(data.id);
                if (!r.ok) setError(r.error);
                refresh();
              })
            }
          >
            <UserPlus /> Agregar a la lista
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="relative min-w-60 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-12 pl-9 text-base" placeholder="Buscar nombre, empresa, gafete…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {(
          [
            ["all", "Todos"],
            ["PENDING", "Sin confirmar"],
            ["PRESENT", "Presentes"],
            ["MISSING", "No localizados"],
          ] as const
        ).map(([k, label]) => (
          <Button key={k} variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>
            {label}
          </Button>
        ))}
      </div>

      <ul className="divide-y rounded-lg border print:text-xs">
        {rows.length === 0 && <li className="p-6 text-center text-muted-foreground">Nadie en esta vista.</li>}
        {rows.map((r) => (
          <li
            key={r.checkId}
            data-testid="muster-row"
            data-status={r.status}
            className={cn(
              "flex flex-wrap items-center gap-3 p-3 print:break-inside-avoid print:py-1",
              r.status === "PRESENT" && "bg-emerald-50 dark:bg-emerald-950/20",
              r.status === "MISSING" && "bg-destructive/10",
            )}
          >
            {r.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.photoUrl} alt="" className="size-12 rounded-full object-cover print:hidden" />
            ) : (
              <div className="size-12 rounded-full bg-muted print:hidden" />
            )}
            <div className="min-w-48 flex-1">
              <p className="font-semibold">{r.name}</p>
              <p className="text-sm text-muted-foreground">
                {PERSON_TYPE[r.personType] ?? r.personType}
                {r.company && ` · ${r.company}`}
                {r.host && ` · visita a ${r.host}`}
                {r.badge && ` · gafete ${r.badge}`}
              </p>
              <p className="text-xs text-muted-foreground">
                Entrada {formatSiteTime(r.entryAt, tz)} · {r.entryCheckpoint}
                {r.exitedAt && ` · salió por caseta ${formatSiteTime(r.exitedAt, tz)}`}
                {r.checkedBy && r.checkedAt && ` · marcado por ${r.checkedBy} ${formatSiteTime(r.checkedAt, tz)}`}
              </p>
            </div>
            <StatusBadge row={r} />
            {!closed && (
              <div className="flex gap-2 print:hidden">
                {r.status !== "PRESENT" && (
                  <Button size="lg" className="bg-emerald-600 hover:bg-emerald-700" disabled={busy === r.checkId} onClick={() => mark(r, "PRESENT")}>
                    <Check /> Presente
                  </Button>
                )}
                {r.status !== "MISSING" && (
                  <Button size="lg" variant="destructive" disabled={busy === r.checkId} onClick={() => mark(r, "MISSING")}>
                    <UserX /> No localizado
                  </Button>
                )}
                {r.status !== "PENDING" && (
                  <Button size="lg" variant="outline" disabled={busy === r.checkId} onClick={() => mark(r, "PENDING")} aria-label="Deshacer">
                    <Undo2 />
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      {closed ? (
        data.notes && (
          <div className="rounded-lg border p-3">
            <p className="text-sm font-semibold">Notas de cierre</p>
            <p className="whitespace-pre-wrap text-sm">{data.notes}</p>
          </div>
        )
      ) : (
        <div className="space-y-2 rounded-lg border p-4 print:hidden">
          {!closing ? (
            <Button variant="outline" onClick={() => setClosing(true)}>
              Cerrar evacuación
            </Button>
          ) : (
            <>
              <p className="text-sm">
                Al cerrar se conserva la lista como reporte. {c.pending > 0 && <strong>Quedan {c.pending} sin confirmar.</strong>}
              </p>
              <Textarea placeholder="Notas (motivo, simulacro, observaciones)…" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
              <div className="flex gap-2">
                <Button
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await closeMusterAction(data.id, notes);
                      if (!r.ok) return setError(r.error);
                      refresh();
                    })
                  }
                >
                  {pending && <Loader2 className="animate-spin" />} Confirmar cierre
                </Button>
                <Button variant="ghost" onClick={() => setClosing(false)}>
                  Cancelar
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function recount(rows: MusterRow[]): MusterDetail["counts"] {
  return {
    total: rows.length,
    present: rows.filter((r) => r.status === "PRESENT").length,
    missing: rows.filter((r) => r.status === "MISSING").length,
    exited: rows.filter((r) => r.status === "PENDING" && r.exitedAt).length,
    pending: rows.filter((r) => r.status === "PENDING" && !r.exitedAt).length,
  };
}

function StatusBadge({ row }: { row: MusterRow }) {
  if (row.status === "PRESENT") return <Badge className="bg-emerald-600">Presente</Badge>;
  if (row.status === "MISSING") return <Badge variant="destructive">No localizado</Badge>;
  if (row.exitedAt) return <Badge variant="secondary">Salió</Badge>;
  return <Badge variant="outline">Sin confirmar</Badge>;
}

function Counter({ label, value, className, testId }: { label: string; value: number; className?: string; testId?: string }) {
  return (
    <div className="rounded-lg border p-3 text-center">
      <p className={cn("text-3xl font-bold tabular-nums", className)} data-testid={testId}>
        {value}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
