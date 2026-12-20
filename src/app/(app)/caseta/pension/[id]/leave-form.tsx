"use client";
import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { pensionLeaveAction } from "../actions";

/** Salida del patio pensión sin llamada: la unidad se retira sin entrar a la planta. */
export function LeaveForm({ checkpointId, pensionStayId, hasCall }: { checkpointId: string; pensionStayId: string; hasCall: boolean }) {
  const [pending, start] = useTransition();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (done) return <Alert variant="success" className="text-base font-semibold" role="status">{done}</Alert>;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Salida sin llamada</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {hasCall && <Alert variant="warning">Esta unidad tiene una llamada a andén vigente; al darle salida la llamada se cancela y Embarques lo verá.</Alert>}
        {error && <Alert variant="destructive">{error}</Alert>}
        <div className="space-y-2">
          <Label htmlFor="leaveReason">Motivo</Label>
          <Textarea id="leaveReason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Ej. el transportista la retiró, cita reprogramada" />
        </div>
        <Button
          type="button"
          variant="destructive"
          size="lg"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await pensionLeaveAction({ checkpointId, pensionStayId, reason });
              if (!r.ok) setError(r.fields?.reason ?? r.error);
              else setDone(r.message);
            })
          }
        >
          <LogOut /> {pending ? "Registrando…" : "Registrar salida del patio pensión"}
        </Button>
      </CardContent>
    </Card>
  );
}
