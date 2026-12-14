"use client";
import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface SupervisorCredentials {
  username: string;
  password: string;
  totp: string;
  justification: string;
}

export const emptySupervisor: SupervisorCredentials = { username: "", password: "", totp: "", justification: "" };

interface Props {
  title?: string;
  reasons: string[];
  value: SupervisorCredentials;
  onChange: (v: SupervisorCredentials) => void;
  onAuthorize: () => void;
  pending: boolean;
  actionLabel: string;
  errors?: Record<string, string>;
  cancelHref?: string;
  cancelLabel?: string;
  note?: string;
}

/** Captura presencial de credenciales de supervisor + justificación (D-025). */
export function SupervisorAuthCard({ title, reasons, value, onChange, onAuthorize, pending, actionLabel, errors = {}, cancelHref = "/caseta", cancelLabel = "No autorizar", note }: Props) {
  const err = errors["supervisor.justification"] ?? errors["supervisor.username"] ?? errors["supervisor.password"] ?? errors["supervisor"];
  return (
    <Card className="border-2 border-warning">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <AlertTriangle className="size-5 text-warning" /> {title ?? "Autorización de supervisor requerida"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {reasons.map((r) => (
          <p key={r} className="font-medium">
            • {r}
          </p>
        ))}
        <p className="text-sm text-muted-foreground">{note ?? "Se generó una alerta. El supervisor debe capturar sus credenciales y la justificación en este dispositivo."}</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Input className="h-12" placeholder="Usuario del supervisor" aria-label="Usuario del supervisor" value={value.username} onChange={(e) => onChange({ ...value, username: e.target.value })} autoComplete="off" />
          <Input className="h-12" type="password" placeholder="Contraseña" aria-label="Contraseña del supervisor" value={value.password} onChange={(e) => onChange({ ...value, password: e.target.value })} autoComplete="off" />
          <Input className="h-12" inputMode="numeric" placeholder="Código 2FA (si aplica)" aria-label="Código 2FA" value={value.totp} onChange={(e) => onChange({ ...value, totp: e.target.value })} autoComplete="off" />
        </div>
        <Textarea placeholder="Justificación (mínimo 10 caracteres)" aria-label="Justificación" value={value.justification} onChange={(e) => onChange({ ...value, justification: e.target.value })} rows={2} />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="button" size="xl" className="flex-1" onClick={onAuthorize} disabled={pending}>
            <ShieldCheck /> {actionLabel}
          </Button>
          <Link href={cancelHref} className={buttonVariants({ size: "xl", variant: "outline" })}>
            {cancelLabel}
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
