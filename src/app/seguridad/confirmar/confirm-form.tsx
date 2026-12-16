"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmIdentityAction, type ConfirmState } from "@/lib/auth/reauth-actions";

export function ConfirmForm({ next, back, askCode, passkey }: { next: string; back: string; askCode: boolean; passkey: boolean }) {
  const [state, action, pending] = useActionState<ConfirmState, FormData>(confirmIdentityAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  const webauthnRef = useRef<HTMLInputElement>(null);
  const challengeRef = useRef<HTMLInputElement>(null);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  async function confirmWithPasskey() {
    setPasskeyError(null);
    try {
      const res = await fetch("/api/auth/webauthn/opciones", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!res.ok) throw new Error();
      const { options, challengeId } = await res.json();
      const assertion = await startAuthentication({ optionsJSON: options });
      webauthnRef.current!.value = JSON.stringify(assertion);
      challengeRef.current!.value = challengeId;
      formRef.current!.requestSubmit();
    } catch {
      setPasskeyError("No se pudo usar la passkey. Intenta de nuevo o usa tu contraseña.");
    }
  }

  return (
    <form ref={formRef} action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="volver" value={back} />
      <input type="hidden" name="webauthn" ref={webauthnRef} />
      <input type="hidden" name="challengeId" ref={challengeRef} />
      {(state.error || passkeyError) && <Alert variant="destructive">{state.error ?? passkeyError}</Alert>}
      {passkey && (
        <>
          <Button type="button" variant="outline" className="w-full" onClick={confirmWithPasskey} disabled={pending}>
            <Fingerprint /> Confirmar con passkey o llave de seguridad
          </Button>
          <p className="text-center text-xs text-muted-foreground">o con tu contraseña</p>
        </>
      )}
      <div className="space-y-2">
        <Label htmlFor="password">Contraseña</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" autoFocus={!passkey} />
      </div>
      {askCode && (
        <div className="space-y-2">
          <Label htmlFor="code" className="flex items-center gap-2">
            <KeyRound className="size-4" /> Código de tu app (6 dígitos) o de recuperación
          </Label>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" />
        </div>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Verificando…" : "Confirmar"}
      </Button>
    </form>
  );
}

/** Dispara la descarga que pidió confirmación (una sola vez). */
export function StartDownload({ href }: { href: string }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    window.location.assign(href);
  }, [href]);
  return (
    <p className="text-sm text-muted-foreground">
      Si no comienza, <a className="underline" href={href}>descárgala aquí</a>.
    </p>
  );
}
