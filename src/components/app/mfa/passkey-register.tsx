"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startRegistration } from "@simplewebauthn/browser";
import { Fingerprint } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { beginPasskeyRegistrationAction, finishPasskeyRegistrationAction } from "@/lib/auth/mfa-actions";

/** Registra una passkey o llave FIDO2 (huella, rostro, PIN del equipo o llave USB/NFC). */
export function PasskeyRegister() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function register() {
    setMessage(null);
    start(async () => {
      try {
        const { options, challengeId } = await beginPasskeyRegistrationAction();
        const response = await startRegistration({ optionsJSON: options });
        const r = await finishPasskeyRegistrationAction(challengeId, response, name || "Llave de seguridad");
        setMessage(r.ok ? { ok: true, text: "Passkey registrada." } : { ok: false, text: r.message ?? "No se pudo registrar." });
        if (r.ok) {
          setName("");
          router.refresh();
        }
      } catch {
        setMessage({ ok: false, text: "Se canceló o el equipo no admite passkeys." });
      }
    });
  }

  return (
    <div className="space-y-2">
      {message && <Alert variant={message.ok ? "success" : "destructive"}>{message.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre (ej. Laptop oficina)" maxLength={60} className="w-56" aria-label="Nombre de la passkey" />
        <Button type="button" variant="outline" onClick={register} disabled={pending}>
          <Fingerprint /> {pending ? "Esperando al equipo…" : "Agregar passkey"}
        </Button>
      </div>
    </div>
  );
}
