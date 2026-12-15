"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, LogOut } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useRunOrQueue } from "@/components/app/offline";
import { exitAction } from "../../actions";

interface Props {
  checkpointId: string;
  recordId: string;
  personName: string;
  badgeFolio: string | null;
  items: { id: string; description: string; serialNumber: string | null }[];
  /** Mensaje si el registro ya no admite salida (cerrado, de carga...). */
  blockedMessage?: string | null;
}

export function ExitForm({ checkpointId, recordId, personName, badgeFolio, items, blockedMessage }: Props) {
  const [badgeReturned, setBadgeReturned] = useState<boolean | null>(null);
  const [verified, setVerified] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ message: string; warnings: string[] } | null>(null);
  const [pending, start] = useTransition();
  const runOrQueue = useRunOrQueue();
  const [clientId] = useState(() => crypto.randomUUID());

  if (done) {
    return (
      <div className="space-y-4 rounded-xl border-2 border-success p-8 text-center">
        <CheckCircle2 className="mx-auto size-16 text-success" />
        <p className="text-2xl font-bold">{done.message}</p>
        {done.warnings.map((w) => (
          <Alert key={w} variant="warning" className="text-base">
            {w}
          </Alert>
        ))}
        <div className="flex justify-center gap-3">
          <Link href="/caseta/salida" className={buttonVariants({ size: "lg" })}>
            Otra salida
          </Link>
          <Link href="/caseta" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Volver a caseta
          </Link>
        </div>
      </div>
    );
  }

  // La confirmación se conserva aunque la página se vuelva a pintar con el registro ya cerrado.
  if (blockedMessage) {
    return (
      <Alert variant="warning" className="text-base">
        {blockedMessage}
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      {badgeFolio && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">¿Devolvió el gafete {badgeFolio}?</h2>
          <div className="grid grid-cols-2 gap-3">
            {[
              { v: true, label: "Sí, lo devolvió", cls: "border-success bg-success text-success-foreground" },
              { v: false, label: "No lo devolvió", cls: "border-destructive bg-destructive text-destructive-foreground" },
            ].map((o) => (
              <button
                key={String(o.v)}
                type="button"
                aria-pressed={badgeReturned === o.v}
                onClick={() => setBadgeReturned(o.v)}
                className={cn("h-16 rounded-lg border-2 text-lg font-bold", badgeReturned === o.v ? o.cls : "bg-card")}
              >
                {o.label}
              </button>
            ))}
          </div>
          {badgeReturned === false && <Alert variant="warning">El gafete quedará como extraviado y se generará una alerta.</Alert>}
        </section>
      )}

      {items.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Verifica las pertenencias declaradas</h2>
          {items.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-4 text-base">
              <input
                type="checkbox"
                className="size-6"
                checked={verified.has(i.id)}
                onChange={(e) =>
                  setVerified((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(i.id);
                    else n.delete(i.id);
                    return n;
                  })
                }
              />
              <span>
                {i.description}
                {i.serialNumber && <span className="ml-2 font-mono text-sm text-muted-foreground">S/N {i.serialNumber}</span>}
              </span>
            </label>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Observaciones de salida</h2>
        <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Opcional" />
      </section>

      {error && <Alert variant="destructive" className="text-base font-semibold">{error}</Alert>}

      <Button
        size="xl"
        variant="destructive"
        className="w-full"
        disabled={pending || (!!badgeFolio && badgeReturned === null)}
        onClick={() =>
          start(async () => {
            setError(null);
            const payload = { clientId, checkpointId, recordId, badgeReturned: badgeFolio ? badgeReturned : null, verifiedItemIds: [...verified], exitNotes: notes || null };
            const out = await runOrQueue({ kind: "exit", clientId, summary: `Salida de ${personName}`, payload }, () => exitAction(payload));
            if (out.queued && out.failed) return setError(out.message);
            if (out.queued) return setDone({ message: "Salida guardada sin conexión", warnings: [out.message] });
            const r = out.result;
            if (!r.ok) setError(r.error);
            else setDone({ message: r.message, warnings: r.warnings });
          })
        }
      >
        <LogOut /> {pending ? "Registrando…" : "Registrar salida"}
      </Button>
    </div>
  );
}
