"use client";
import { useState, useTransition } from "react";
import { Factory, Megaphone, ParkingSquare, Warehouse, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { DOCK_CALL_STATUS, PENSION_KIND } from "@/lib/labels";
import type { ShippingBoard, ShippingPensionRow } from "@/lib/pension/shipping";
import { cn } from "@/lib/utils";
import { cancelDockCallAction, changeDockCallAction, requestDockCallAction } from "./actions";

function duration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

const DOCK_TONE = {
  free: "border-success bg-success/10",
  occupied: "border-destructive bg-destructive/10",
  called: "border-warning bg-warning/15",
} as const;
const DOCK_LABEL = { free: "Libre", occupied: "Ocupado", called: "Unidad llamada" } as const;

export function ShippingBoardView({ board, canRequest }: { board: ShippingBoard; canRequest: boolean }) {
  const [tab, setTab] = useState<"pension" | "plant">("pension");
  const [flash, setFlash] = useState<string | null>(null);
  const called = board.pension.filter((p) => p.call).length;
  return (
    <div className="space-y-6">
      {flash && (
        <Alert variant="success" role="status" className="flex items-center justify-between">
          <span>{flash}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => setFlash(null)}>
            <X className="size-4" />
          </button>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Warehouse className="size-5" /> Andenes
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6" data-testid="dock-grid">
          {board.docks.map((d) => (
            <div key={d.id} className={cn("rounded-lg border-2 p-3 text-sm", DOCK_TONE[d.state])} data-testid={`dock-${d.state}`}>
              <p className="font-bold">{d.name}</p>
              <p>{DOCK_LABEL[d.state]}</p>
              {d.occupant && <p className="truncate text-muted-foreground">{d.occupant}</p>}
              {d.calls.map((c) => (
                <p key={c} className="truncate text-muted-foreground">
                  ↳ {c}
                </p>
              ))}
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex gap-2" role="tablist">
        <Button role="tab" aria-selected={tab === "pension"} variant={tab === "pension" ? "default" : "outline"} onClick={() => setTab("pension")} data-testid="tab-pension">
          <ParkingSquare /> Patio pensión ({board.pension.length}
          {called > 0 && ` · ${called} llamada(s)`})
        </Button>
        <Button role="tab" aria-selected={tab === "plant"} variant={tab === "plant" ? "default" : "outline"} onClick={() => setTab("plant")} data-testid="tab-plant">
          <Factory /> En planta ({board.plant.length})
        </Button>
      </div>

      {tab === "pension" ? (
        board.pension.length === 0 ? (
          <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay unidades esperando en el patio pensión.</p>
        ) : (
          <ul className="space-y-2" data-testid="shipping-pension">
            {board.pension.map((r) => (
              <PensionItem key={r.id} row={r} docks={board.docks} canRequest={canRequest} onDone={setFlash} />
            ))}
          </ul>
        )
      ) : board.plant.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay unidades de carga dentro de la planta.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border" data-testid="shipping-plant">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="p-2">Tracto</th>
                <th className="p-2">Remolque</th>
                <th className="p-2">Transportista</th>
                <th className="p-2">Movimiento</th>
                <th className="p-2">Embarque</th>
                <th className="p-2">Andén</th>
                <th className="p-2 text-right">En andén</th>
                <th className="p-2 text-right">Dentro</th>
              </tr>
            </thead>
            <tbody>
              {board.plant.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="p-2 font-semibold">
                    {c.tractorEconomic}
                    {c.fromPension && (
                      <Badge variant="secondary" className="ml-2">
                        De pensión
                      </Badge>
                    )}
                    {c.status === "EXIT_BLOCKED" && (
                      <Badge variant="destructive" className="ml-2">
                        Salida bloqueada
                      </Badge>
                    )}
                  </td>
                  <td className="p-2">{c.trailerEconomic ?? "—"}</td>
                  <td className="p-2">{c.carrier}</td>
                  <td className="p-2">{c.movement}</td>
                  <td className="p-2">{c.shipmentCode ?? "—"}</td>
                  <td className="p-2">{c.dock ?? "Sin andén"}</td>
                  <td className="p-2 text-right tabular-nums">{c.minutesAtDock === null ? "—" : duration(c.minutesAtDock)}</td>
                  <td className="p-2 text-right tabular-nums">{duration(c.minutesInside)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PensionItem({ row, docks, canRequest, onDone }: { row: ShippingPensionRow; docks: ShippingBoard["docks"]; canRequest: boolean; onDone: (m: string) => void }) {
  const [mode, setMode] = useState<null | "call" | "change" | "cancel">(null);
  const [dockId, setDockId] = useState(row.call?.dockId ?? "");
  const [priority, setPriority] = useState(row.call?.priority ?? "NORMAL");
  const [note, setNote] = useState(row.call?.note ?? "");
  const [reason, setReason] = useState("");
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const c = row.call;
  const changeable = c && (c.status === "PENDING" || c.status === "NOTIFIED");

  const close = () => {
    setMode(null);
    setWarnings(null);
    setError(null);
  };

  const submit = (confirmBusy: boolean) =>
    start(async () => {
      setError(null);
      const r =
        mode === "cancel"
          ? await cancelDockCallAction({ dockCallId: c!.id, reason })
          : mode === "change"
            ? await changeDockCallAction({ dockCallId: c!.id, dockId, priority, note: note || null, confirmBusy })
            : await requestDockCallAction({ pensionStayId: row.id, dockId, priority, note: note || null, confirmBusy });
      if (!r.ok) {
        setError(Object.values(r.fields ?? {})[0] ?? r.error);
        return;
      }
      if ("result" in r && r.result.status === "confirm") {
        setWarnings(r.result.warnings);
        return;
      }
      onDone("result" in r && r.result.status === "ok" ? r.result.message : "message" in r ? r.message : "Listo.");
      close();
    });

  return (
    <li className={cn("rounded-lg border-l-8 bg-card p-3 shadow-sm", c?.priority === "URGENT" ? "border-l-destructive" : c ? "border-l-warning" : "border-l-success")} data-testid="shipping-row">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold">
            {row.tractorEconomic ? `${row.tractorEconomic}${row.tractorPlate ? ` · ${row.tractorPlate}` : ""}` : `Remolque ${row.trailerEconomic}`}
            {row.tractorEconomic && row.trailerEconomic && <span className="font-normal text-muted-foreground"> · remolque {row.trailerEconomic}</span>}
          </p>
          <p className="text-sm text-muted-foreground">
            {PENSION_KIND[row.kind]} · {row.carrier} · {row.movement} · {row.operation} · {row.loaded ? "Cargada" : "Vacía"}
            {row.shipmentCode && ` · ${row.shipmentCode}`}
            {row.customerRef && ` · ref. ${row.customerRef}`}
            {row.containerNumber && ` · ${row.containerNumber}`}
          </p>
          {c && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
              <Megaphone className="size-4" /> {c.dock} · {DOCK_CALL_STATUS[c.status]} · hace {duration(c.minutes)}
              {c.priority === "URGENT" && <Badge variant="destructive">Urgente</Badge>}
              {c.note && <span className="font-normal text-muted-foreground">«{c.note}»</span>}
            </p>
          )}
        </div>
        <div className="text-right text-sm">
          <p className="font-semibold tabular-nums">Espera {duration(row.minutes)}</p>
          {canRequest && !mode && (
            <div className="mt-2 flex justify-end gap-2">
              {!c && (
                <Button size="sm" onClick={() => setMode("call")} data-testid="call-dock">
                  <Megaphone /> Llamar a andén
                </Button>
              )}
              {changeable && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setMode("change")}>
                    Cambiar
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setMode("cancel")}>
                    Cancelar llamada
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {mode && (
        <div className="mt-3 space-y-3 rounded-lg border bg-muted/30 p-3">
          {error && <Alert variant="destructive">{error}</Alert>}
          {mode === "cancel" ? (
            <div className="space-y-1">
              <Label htmlFor={`reason-${row.id}`}>Motivo de la cancelación</Label>
              <Input id={`reason-${row.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-[1fr_auto_2fr]">
              <div className="space-y-1">
                <Label htmlFor={`dock-${row.id}`}>Andén</Label>
                <NativeSelect
                  id={`dock-${row.id}`}
                  value={dockId}
                  onChange={(e) => {
                    setDockId(e.target.value);
                    setWarnings(null);
                  }}
                >
                  <option value="">Elige el andén</option>
                  {docks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} · {DOCK_LABEL[d.state]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label>Prioridad</Label>
                <div className="flex gap-1">
                  <Button type="button" size="sm" variant={priority === "NORMAL" ? "default" : "outline"} onClick={() => setPriority("NORMAL")}>
                    Normal
                  </Button>
                  <Button type="button" size="sm" variant={priority === "URGENT" ? "destructive" : "outline"} onClick={() => setPriority("URGENT")}>
                    Urgente
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor={`note-${row.id}`}>Nota para el guardia (opcional)</Label>
                <Input id={`note-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ej. descargar primero" />
              </div>
            </div>
          )}
          {warnings && (
            <Alert variant="warning" className="space-y-1">
              {warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
              <p className="font-semibold">¿Llamar de todos modos?</p>
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {mode === "cancel" ? (
              <Button variant="destructive" disabled={pending} onClick={() => submit(false)}>
                {pending ? "Cancelando…" : "Confirmar cancelación"}
              </Button>
            ) : warnings ? (
              <Button variant="destructive" disabled={pending} onClick={() => submit(true)} data-testid="confirm-busy">
                {pending ? "Enviando…" : "Sí, llamar a este andén"}
              </Button>
            ) : (
              <Button disabled={pending || !dockId} onClick={() => submit(false)} data-testid="send-call">
                {pending ? "Enviando…" : mode === "change" ? "Guardar cambio" : "Enviar llamada"}
              </Button>
            )}
            <Button variant="ghost" onClick={close}>
              Cerrar
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
