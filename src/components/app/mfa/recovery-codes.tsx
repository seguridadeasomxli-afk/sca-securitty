"use client";
import { useActionState } from "react";
import { LifeBuoy } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { generateRecoveryCodesAction, type RecoveryState } from "@/lib/auth/mfa-actions";

/** Genera códigos de recuperación y los muestra una sola vez. */
export function RecoveryCodes({ remaining, hasCodes }: { remaining: number; hasCodes: boolean }) {
  const [state, action, pending] = useActionState<RecoveryState, FormData>(generateRecoveryCodesAction, {});
  if (state.codes) {
    return (
      <div className="space-y-3" data-testid="recovery-codes">
        <Alert variant="warning">
          Guarda estos códigos en un lugar seguro (impresos o en tu gestor de contraseñas). Cada uno sirve una sola vez y
          <strong> no se volverán a mostrar</strong>.
        </Alert>
        <ul className="grid grid-cols-2 gap-2 rounded border bg-muted/40 p-3 font-mono text-sm">
          {state.codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button type="button" variant="outline" onClick={() => navigator.clipboard?.writeText(state.codes!.join("\n"))}>
          Copiar
        </Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2">
      {state.error && <Alert variant="destructive">{state.error}</Alert>}
      <p className="text-sm text-muted-foreground">
        {hasCodes ? `Te quedan ${remaining} códigos sin usar.` : "Aún no tienes códigos de recuperación."} Sirven para entrar si pierdes tu teléfono o tu llave.
      </p>
      {hasCodes && <Input name="password" type="password" autoComplete="current-password" placeholder="Tu contraseña" className="w-56" aria-label="Contraseña para regenerar códigos" />}
      <Button type="submit" variant={hasCodes ? "outline" : "default"} disabled={pending}>
        <LifeBuoy /> {hasCodes ? "Regenerar códigos" : "Generar códigos de recuperación"}
      </Button>
    </form>
  );
}
