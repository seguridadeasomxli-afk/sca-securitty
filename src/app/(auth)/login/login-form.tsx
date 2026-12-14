"use client";
import { useActionState } from "react";
import { KeyRound, LogIn } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginAction, type LoginState } from "./actions";

export function LoginForm({ callbackUrl, notice }: { callbackUrl: string; notice?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      {notice && !state.error && <Alert variant="warning">{notice}</Alert>}
      {state.error && <Alert variant={state.needsTotp && !state.error.includes("incorrecto") ? "default" : "destructive"}>{state.error}</Alert>}
      <div className="space-y-2">
        <Label htmlFor="username">Usuario o correo</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          required
          defaultValue={state.username}
          className="h-12 text-base"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Contraseña</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required className="h-12 text-base" />
      </div>
      {state.needsTotp && (
        <div className="space-y-2">
          <Label htmlFor="totp" className="flex items-center gap-2">
            <KeyRound className="size-4" /> Código de verificación (2FA)
          </Label>
          <Input
            id="totp"
            name="totp"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            autoFocus
            className="h-12 text-center text-xl tracking-[0.5em]"
          />
        </div>
      )}
      <Button type="submit" size="lg" className="w-full" disabled={pending}>
        <LogIn /> {pending ? "Verificando…" : "Iniciar sesión"}
      </Button>
    </form>
  );
}
