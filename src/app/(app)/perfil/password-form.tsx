"use client";
import { PASSWORD_HINT } from "@/lib/validation/password";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePasswordAction, type PasswordState } from "./actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePasswordAction, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="space-y-4">
      {state.message && <Alert variant={state.ok ? "success" : "destructive"}>{state.message}</Alert>}
      {(
        [
          ["currentPassword", "Contraseña actual", "current-password"],
          ["newPassword", "Nueva contraseña", "new-password"],
          ["confirmPassword", "Confirmar nueva contraseña", "new-password"],
        ] as const
      ).map(([name, labelText, ac]) => (
        <div key={name} className="space-y-2">
          <Label htmlFor={name}>{labelText}</Label>
          <Input id={name} name={name} type="password" autoComplete={ac} aria-invalid={!!e[name]} />
          {e[name] && <p className="text-sm font-medium text-destructive">{e[name]}</p>}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
      <Button type="submit" disabled={pending}>
        {pending ? "Guardando…" : "Cambiar contraseña"}
      </Button>
    </form>
  );
}
