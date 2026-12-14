"use client";
import { useState, useTransition } from "react";
import { Handshake, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ResultCard } from "@/components/caseta/result-card";
import { SignaturePad } from "@/components/caseta/signature-pad";
import { handoverAction } from "./actions";

export function HandoverForm({ checkpointId, outgoingName }: { checkpointId: string; outgoingName: string }) {
  const [notes, setNotes] = useState("");
  const [outSig, setOutSig] = useState<string | null>(null);
  const [inSig, setInSig] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <ResultCard
        tone="success"
        title="Turno entregado"
        note="El resumen quedó congelado con ambas firmas."
        links={[
          { href: `/caseta/turno/${done}`, label: "Ver / imprimir entrega" },
          { href: "/caseta", label: "Volver a caseta" },
        ]}
      />
    );
  }

  const submit = () => {
    setErrors({});
    setFormError(null);
    start(async () => {
      const r = await handoverAction({
        checkpointId,
        notes,
        outgoingSignature: outSig ?? "",
        incoming: { username, password, totp: totp || undefined },
        incomingSignature: inSig ?? "",
      });
      if (!r.ok) {
        setErrors(r.fields ?? {});
        setFormError(r.error);
        setPassword("");
        return;
      }
      setDone(r.id);
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Handshake className="size-5" /> Firmar entrega
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="notes">Observaciones para el turno entrante</Label>
          <Textarea id="notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Pendientes, consignas, equipo…" />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <p className="font-semibold">Entrega: {outgoingName}</p>
            <SignaturePad onChange={setOutSig} error={errors.outgoingSignature} />
          </div>
          <div className="space-y-2">
            <p className="font-semibold">Recibe</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="in-user">Usuario</Label>
                <Input id="in-user" autoComplete="off" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="in-pass">Contraseña</Label>
                <Input id="in-pass" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="in-totp">Código 2FA (si lo tiene activado)</Label>
              <Input id="in-totp" inputMode="numeric" maxLength={6} value={totp} onChange={(e) => setTotp(e.target.value)} />
            </div>
            {(errors["incoming.username"] || errors["incoming.password"]) && (
              <p className="text-sm text-destructive">{errors["incoming.username"] ?? errors["incoming.password"]}</p>
            )}
            <SignaturePad onChange={setInSig} error={errors.incomingSignature} />
          </div>
        </div>
        {formError && <p className="rounded-md bg-destructive/10 p-3 text-sm font-medium text-destructive">{formError}</p>}
        <Button size="xl" className="w-full" onClick={submit} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Handshake />} Entregar turno
        </Button>
      </CardContent>
    </Card>
  );
}
