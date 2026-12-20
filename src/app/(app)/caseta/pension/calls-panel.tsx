"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { BellRing, LogOut, Megaphone } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { PensionCall } from "@/lib/pension/queries";
import { cn } from "@/lib/utils";
import { departPensionAction, notifyDockCallAction } from "./actions";

/** Tono corto con Web Audio (sin archivos ni scripts externos: CSP). */
function beep(urgent: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const times = urgent ? [0, 0.3, 0.6] : [0];
    for (const t of times) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = urgent ? 1046 : 880;
      g.gain.setValueAtTime(0.2, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.26);
    }
    window.setTimeout(() => void ctx.close(), 1500);
  } catch {
    /* sin audio disponible */
  }
}

export function CallsPanel({ checkpointId, calls, canAttend }: { checkpointId: string; calls: PensionCall[]; canAttend: boolean }) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  // Aviso visual y sonoro solo para llamadas nuevas (no en la primera carga)
  useEffect(() => {
    const ids = new Set(calls.map((c) => c.id));
    if (seen.current) {
      const added = calls.filter((c) => !seen.current!.has(c.id));
      if (added.length) {
        beep(added.some((c) => c.priority === "URGENT"));
        setFresh(new Set(added.map((c) => c.id)));
      }
    }
    seen.current = ids;
  }, [calls]);

  if (calls.length === 0 && !msg) return null;

  const run = (fn: typeof notifyDockCallAction, dockCallId: string) =>
    start(async () => {
      const r = await fn({ checkpointId, dockCallId });
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });

  return (
    <section className="space-y-3" data-testid="pension-calls">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <BellRing className="size-5 text-warning-foreground" /> Llamadas a andén ({calls.length})
      </h2>
      {msg && (
        <Alert variant={msg.ok ? "success" : "destructive"} role="status">
          {msg.text}
        </Alert>
      )}
      <ul className="space-y-2">
        {calls.map((c) => {
          const trailerOnly = c.stay.kind === "TRAILER_ONLY";
          return (
            <li
              key={c.id}
              data-testid="pension-call"
              className={cn(
                "rounded-xl border-2 p-4 shadow-sm",
                c.priority === "URGENT" ? "border-destructive bg-destructive/10" : "border-warning bg-warning/10",
                fresh.has(c.id) && "animate-pulse",
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xl font-bold">
                    <Megaphone className="size-5" /> {c.dock}
                    {c.priority === "URGENT" && <Badge variant="destructive">URGENTE</Badge>}
                    {c.status === "NOTIFIED" && <Badge variant="secondary">{trailerOnly ? "Yarda avisada" : "Operador avisado"}</Badge>}
                  </p>
                  <p className="text-lg font-semibold">
                    {c.stay.tractorEconomic ? `${c.stay.tractorEconomic} · ${c.stay.tractorPlate}` : `Remolque ${c.stay.trailerEconomic}`}
                    {c.stay.tractorEconomic && c.stay.trailerEconomic && <span className="font-normal"> · remolque {c.stay.trailerEconomic}</span>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {c.stay.driverName ?? "Sin operador (lo mueve el tracto de yarda)"} · {c.stay.carrierSnapshot}
                    {c.stay.location && ` · cajón ${c.stay.location}`} · hace {c.minutes} min
                  </p>
                  {c.note && <p className="mt-1 font-medium">Nota de Embarques: «{c.note}»</p>}
                </div>
                {canAttend && (
                  <div className="flex flex-wrap gap-2">
                    {c.status === "PENDING" && (
                      <Button size="lg" variant="outline" disabled={pending} onClick={() => run(notifyDockCallAction, c.id)} data-testid="call-notify">
                        <BellRing /> {trailerOnly ? "Avisé a yarda" : "Avisé al operador"}
                      </Button>
                    )}
                    <Button size="lg" disabled={pending} onClick={() => run(departPensionAction, c.id)} data-testid="call-depart">
                      <LogOut /> Dar salida de pensión
                    </Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
