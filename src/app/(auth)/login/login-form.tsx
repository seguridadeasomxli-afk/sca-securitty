"use client";
import { useActionState, useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, LifeBuoy, LogIn } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginAction, type LoginState } from "./actions";

/**
 * Inicio de sesión en dos pasos: contraseña y, si la cuenta tiene segundo factor, TOTP,
 * passkey o código de recuperación (SEC-007). Usuario y contraseña se conservan en el estado
 * del navegador entre pasos: el servidor nunca los devuelve.
 */
export function LoginForm({ callbackUrl, notice }: { callbackUrl: string; notice?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const webauthnRef = useRef<HTMLInputElement>(null);
  const challengeRef = useRef<HTMLInputElement>(null);
  const methods = state.mfaMethods ?? [];
  const step2 = methods.length > 0;

  async function usePasskey() {
    setPasskeyError(null);
    try {
      const res = await fetch("/api/auth/webauthn/opciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!res.ok) throw new Error();
      const { options, challengeId } = await res.json();
      const assertion = await startAuthentication({ optionsJSON: options });
      // Se escriben directo en el DOM: un estado de React podría no haberse pintado al enviar
      webauthnRef.current!.value = JSON.stringify(assertion);
      challengeRef.current!.value = challengeId;
      formRef.current?.requestSubmit();
      webauthnRef.current!.value = "";
      challengeRef.current!.value = "";
    } catch {
      setPasskeyError("No se pudo usar la passkey. Intenta de nuevo o usa otro método.");
    }
  }

  return (
    <form
      ref={formRef}
      action={action}
      className="space-y-4"
      noValidate
    >
      <input type="hidden" name="callbackUrl" value={callbackUrl} />
      <input type="hidden" name="mfaMethods" value={methods.join(",")} />
      <input ref={webauthnRef} type="hidden" name="webauthn" defaultValue="" />
      <input ref={challengeRef} type="hidden" name="challengeId" defaultValue="" />
      {notice && !state.error && !step2 && <Alert variant="warning">{notice}</Alert>}
      {state.info && !state.error && <Alert>{state.info}</Alert>}
      {state.error && <Alert variant="destructive">{state.error}</Alert>}
      {passkeyError && <Alert variant="destructive">{passkeyError}</Alert>}

      <div className={step2 ? "hidden" : "space-y-4"}>
        <div className="space-y-2">
          <Label htmlFor="username">Usuario o correo</Label>
          <Input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="h-12 text-base"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Contraseña</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-12 text-base"
          />
        </div>
      </div>

      {step2 && (
        <div className="space-y-4" data-testid="mfa-step">
          <p className="text-sm text-muted-foreground">
            Cuenta: <strong>{username}</strong>
          </p>
          {methods.includes("totp") && !useRecovery && (
            <div className="space-y-2">
              <Label htmlFor="totp" className="flex items-center gap-2">
                <KeyRound className="size-4" /> Código de tu app de autenticación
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
          {methods.includes("webauthn") && !useRecovery && (
            <Button type="button" variant="outline" size="lg" className="w-full" onClick={usePasskey} disabled={pending}>
              <Fingerprint /> Usar passkey o llave de seguridad
            </Button>
          )}
          {useRecovery && (
            <div className="space-y-2">
              <Label htmlFor="recovery" className="flex items-center gap-2">
                <LifeBuoy className="size-4" /> Código de recuperación
              </Label>
              <Input id="recovery" name="recovery" autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX" maxLength={20} autoFocus className="h-12 text-center font-mono text-lg" />
              <p className="text-xs text-muted-foreground">Cada código sirve una sola vez.</p>
            </div>
          )}
          {methods.includes("recovery") && (
            <button type="button" className="text-sm text-primary underline-offset-4 hover:underline" onClick={() => setUseRecovery((v) => !v)}>
              {useRecovery ? "Usar mi app o passkey" : "No tengo mi teléfono ni mi llave: usar código de recuperación"}
            </button>
          )}
        </div>
      )}

      {(!step2 || methods.includes("totp") || useRecovery) && (
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          <LogIn /> {pending ? "Verificando…" : step2 ? "Verificar" : "Iniciar sesión"}
        </Button>
      )}
    </form>
  );
}
