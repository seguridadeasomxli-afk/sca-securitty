"use client";
import { useActionState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resetPasswordAction, type ResetState } from "../actions";

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPasswordAction.bind(null, token), {});
  if (state.ok) {
    return (
      <div className="space-y-4">
        <Alert variant="success" data-testid="reset-done">
          Listo: tu contraseña cambió y se cerraron tus sesiones abiertas.
        </Alert>
        <Link href="/login" className="block text-center text-sm underline">
          Iniciar sesión
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert variant="destructive">{state.error}</Alert>}
      {state.expired && (
        <Link href="/recuperar" className="block text-sm underline">
          Pedir un enlace nuevo
        </Link>
      )}
      <div className="space-y-2">
        <Label htmlFor="password">Contraseña nueva</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required autoFocus />
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Confírmala</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
      </div>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Guardando…" : "Guardar contraseña"}
      </Button>
    </form>
  );
}
