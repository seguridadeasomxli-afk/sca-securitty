"use client";
import { useActionState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestResetAction, type ResetRequestState } from "./actions";

export function RequestForm() {
  const [state, action, pending] = useActionState<ResetRequestState, FormData>(requestResetAction, {});
  if (state.done) {
    return (
      <div className="space-y-4">
        <Alert variant="success" data-testid="reset-requested">{state.message}</Alert>
        <p className="text-sm text-muted-foreground">
          Si no llega en unos minutos revisa la carpeta de spam o pide a tu supervisor que restablezca tu contraseña.
        </p>
        <Link href="/login" className="block text-center text-sm underline">
          Volver a iniciar sesión
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert variant="destructive">{state.error}</Alert>}
      <div className="space-y-2">
        <Label htmlFor="identifier">Usuario o correo</Label>
        <Input id="identifier" name="identifier" autoComplete="username" autoFocus required maxLength={254} />
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Enviando…" : "Enviar enlace"}
      </Button>
      <p className="text-xs text-muted-foreground">
        Al entrar con tu contraseña nueva se te seguirá pidiendo tu segundo factor (app o passkey).
      </p>
      <Link href="/login" className="block text-center text-sm text-muted-foreground underline">
        Cancelar
      </Link>
    </form>
  );
}
