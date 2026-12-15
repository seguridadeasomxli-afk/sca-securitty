"use client";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { useOffline } from "@/components/app/offline";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { listQueue, QUEUE_EVENT, removeItem, updateItem, type QueueItem } from "@/lib/offline/queue";
import { OFFLINE_KIND_LABEL } from "@/lib/offline/rules";

const fmt = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" });

export function PendingQueue() {
  const s = useOffline();
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const load = useCallback(() => {
    listQueue()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(QUEUE_EVENT, load);
    return () => window.removeEventListener(QUEUE_EVENT, load);
  }, [load]);

  if (!items) return null;
  const mine = items.filter((i) => i.userId === s.userId);
  const others = items.filter((i) => i.userId !== s.userId);

  return (
    <div className="space-y-4" data-testid="pending-queue">
      <div className="flex flex-wrap items-center gap-3">
        {!s.online && (
          <Alert variant="destructive" className="flex flex-1 items-center gap-2">
            <CloudOff className="size-5" /> Sin conexión. Sigue registrando: todo queda guardado en la tableta.
          </Alert>
        )}
        {s.needsLogin && <Alert variant="warning">Tu sesión expiró: inicia sesión de nuevo para enviar los pendientes.</Alert>}
        {s.deviceProblem && <Alert variant="destructive">{s.deviceProblem}</Alert>}
        <Button size="lg" onClick={s.syncNow} disabled={!s.online || s.syncing}>
          <RefreshCw className={s.syncing ? "animate-spin" : ""} /> Sincronizar ahora
        </Button>
      </div>

      {mine.length === 0 && <Card className="p-8 text-center text-muted-foreground">No hay registros pendientes en esta tableta.</Card>}

      {mine.map((i) => (
        <Card key={i.id} className="flex flex-wrap items-start justify-between gap-3 p-4" data-testid="queue-item">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{i.summary}</span>
              <Badge variant={i.status === "conflict" ? "destructive" : "secondary"}>{i.status === "conflict" ? "No se pudo aplicar" : "Pendiente"}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {OFFLINE_KIND_LABEL[i.kind]} · capturado {fmt(i.capturedAt)}
              {i.attempts > 0 && ` · ${i.attempts} intento(s)`}
            </p>
            {i.error && (
              <p className="flex items-start gap-1 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {i.error}
              </p>
            )}
          </div>
          {i.status === "conflict" && (
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => updateItem({ ...i, status: "pending", error: undefined }).then(s.syncNow)}>
                <RefreshCw /> Reintentar
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  if (window.confirm("¿Descartar este registro? Si la persona sí entró o salió, captúralo de nuevo con el supervisor.")) void removeItem(i.id);
                }}
              >
                <Trash2 /> Descartar
              </Button>
            </div>
          )}
        </Card>
      ))}

      {others.length > 0 && (
        <Alert variant="warning">
          Hay {others.length} registro(s) cifrados capturados por {[...new Set(others.map((o) => o.userName))].join(", ")}. Solo esa persona puede verlos y enviarlos al iniciar sesión en esta tableta.
        </Alert>
      )}
    </div>
  );
}
