"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Hand, Loader2, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { acknowledgeAlertAction, releaseCargoAction, resolveAlertAction } from "../actions";

interface Props {
  alertId: string;
  status: string;
  canManage: boolean;
  canRelease: boolean;
  releaseLabel: string | null;
}

/** Atender, resolver y (para salidas bloqueadas) liberar a distancia. */
export function AlertActions({ alertId, status, canManage, canRelease, releaseLabel }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [release, setRelease] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (fn: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <div className="space-y-4">
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "rounded-md bg-success/10 p-3 text-sm font-medium text-success" : "rounded-md bg-destructive/10 p-3 text-sm font-medium text-destructive"}>
          {msg.text}
        </p>
      )}
      {canRelease && releaseLabel && (
        <div className="space-y-2 rounded-lg border-2 border-warning p-3">
          <p className="font-semibold">{releaseLabel}</p>
          <p className="text-sm text-muted-foreground">Al liberar, la caseta registra la salida sin pedir tus credenciales. Queda en auditoría como liberación remota.</p>
          <Label htmlFor="release">Justificación</Label>
          <Textarea id="release" value={release} onChange={(e) => setRelease(e.target.value)} rows={2} maxLength={1000} />
          <Button variant="destructive" disabled={pending || release.trim().length < 10} onClick={() => run(() => releaseCargoAction({ alertId, justification: release }), () => setRelease(""))}>
            {pending ? <Loader2 className="animate-spin" /> : <Unlock />} Liberar salida
          </Button>
        </div>
      )}
      {canManage && status === "OPEN" && (
        <Button variant="outline" size="lg" disabled={pending} onClick={() => run(() => acknowledgeAlertAction(alertId))}>
          <Hand /> Atender (tomar la alerta)
        </Button>
      )}
      {canManage && status !== "RESOLVED" && (
        <div className="space-y-2">
          <Label htmlFor="resolution">Resolución</Label>
          <Textarea id="resolution" value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} placeholder="Qué se hizo y con qué resultado" />
          <Button disabled={pending || text.trim().length < 5} onClick={() => run(() => resolveAlertAction({ alertId, resolution: text }), () => setText(""))}>
            {pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Marcar como resuelta
          </Button>
        </div>
      )}
    </div>
  );
}
