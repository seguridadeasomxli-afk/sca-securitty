"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setPinAction, type PinState } from "./actions";

export function PinForm({ hasPin, locked }: { hasPin: boolean; locked: boolean }) {
  const [state, action, pending] = useActionState<PinState, FormData>(setPinAction, {});
  return (
    <form action={action} className="space-y-4" data-testid="pin-form">
      <p className="text-sm text-muted-foreground">
        {hasPin ? (locked ? "Tu PIN está bloqueado por intentos fallidos: define uno nuevo." : "Ya tienes un PIN de caseta. Puedes cambiarlo aquí.") : "Aún no tienes PIN. Con él entras más rápido en las tabletas registradas de tu caseta."}
      </p>
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      <div className="space-y-2">
        <Label htmlFor="pin-current">Contraseña actual</Label>
        <Input id="pin-current" name="currentPassword" type="password" autoComplete="current-password" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="pin-new">PIN nuevo (6 dígitos)</Label>
          <Input id="pin-new" name="pin" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="off" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="pin-confirm">Confirmar PIN</Label>
          <Input id="pin-confirm" name="confirmPin" type="password" inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="off" />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Sin dígitos repetidos ni secuencias (111111, 123456). Tras 5 intentos fallidos se bloquea.</p>
      <Button type="submit" disabled={pending}>
        {pending ? "Guardando…" : "Guardar PIN"}
      </Button>
    </form>
  );
}
