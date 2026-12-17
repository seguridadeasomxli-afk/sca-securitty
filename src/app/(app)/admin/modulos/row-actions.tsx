"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { revertAction, reviewAction } from "./actions";

/** Revertir un cambio del historial (pide motivo). */
export function RevertButton({ changeId }: { changeId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="revert">
        <RotateCcw /> Revertir
      </Button>
    );
  return (
    <div className="flex min-w-64 flex-col gap-1">
      <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo de la reversión" aria-label="Motivo de la reversión" />
      <div className="flex gap-1">
        <Button
          size="sm"
          disabled={busy || reason.trim().length < 5}
          onClick={() =>
            start(async () => {
              const r = await revertAction({ changeId, reason });
              setMsg(r.ok ? r.message : r.error);
              if (r.ok) router.refresh();
            })
          }
        >
          Confirmar
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
      {msg && <span className="text-xs">{msg}</span>}
    </div>
  );
}

/** Aprobar o rechazar una solicitud de doble control. */
export function ReviewButtons({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const go = (approve: boolean) =>
    start(async () => {
      const r = await reviewAction({ requestId, approve, note });
      setMsg(r.ok ? r.message : r.error);
      if (r.ok) router.refresh();
    });
  return (
    <div className="flex min-w-64 flex-col gap-1">
      <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota" />
      <div className="flex gap-1">
        <Button size="sm" disabled={busy} onClick={() => go(true)} data-testid="approve">
          <Check /> Aprobar
        </Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => go(false)}>
          <X /> Rechazar
        </Button>
      </div>
      {msg && <span className="text-xs">{msg}</span>}
    </div>
  );
}
