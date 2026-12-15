/* eslint-disable @next/next/no-img-element */
import QRCode from "qrcode";
import { ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { mfaStatus } from "@/lib/auth/mfa";
import { confirmTotpAction, disableTotpAction, removePasskeyAction, startTotpSetupAction } from "@/lib/auth/mfa-actions";
import { totpUri } from "@/lib/auth/totp";
import { decrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { formatSiteDateTime } from "@/lib/time";
import { PasskeyRegister } from "./passkey-register";
import { RecoveryCodes } from "./recovery-codes";

const MESSAGES: Record<string, { variant: "success" | "destructive" | "default"; text: string }> = {
  activado: { variant: "success", text: "App de autenticación activada." },
  desactivado: { variant: "default", text: "App de autenticación desactivada." },
  eliminada: { variant: "default", text: "Passkey eliminada." },
  desactivar: { variant: "destructive", text: "Contraseña o código incorrectos." },
  passkey: { variant: "destructive", text: "Contraseña incorrecta." },
  "ultimo-factor": { variant: "destructive", text: "Tu rol exige segundo factor: agrega otro método antes de quitar este." },
};

/** Segundo factor de la cuenta: app TOTP, passkeys y códigos de recuperación (SEC-007). */
export async function MfaPanel({
  userId,
  timezone,
  returnTo,
  query,
}: {
  userId: string;
  timezone: string;
  returnTo: string;
  query: { "2fa"?: string; error?: string; passkey?: string };
}) {
  const [record, status, passkeys, totalCodes] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    mfaStatus(userId),
    prisma.webAuthnCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" } }),
    prisma.mfaRecoveryCode.count({ where: { userId } }),
  ]);
  const settingUp = query["2fa"] === "configurar" && !record.totpEnabled && !!record.totpSecret;
  let qr: string | null = null;
  let secret: string | null = null;
  if (settingUp) {
    secret = decrypt(record.totpSecret!);
    qr = await QRCode.toDataURL(totpUri(secret, record.username), { margin: 1, width: 220 });
  }
  const notice = MESSAGES[query["2fa"] ?? ""] ?? MESSAGES[query.error ?? ""] ?? MESSAGES[query.passkey ?? ""];
  const strong = status.totp || status.webauthn > 0;

  return (
    <div className="space-y-6">
      {notice && <Alert variant={notice.variant}>{notice.text}</Alert>}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            App de autenticación (TOTP)
            {record.totpEnabled ? <Badge variant="success">Activa</Badge> : <Badge variant="secondary">Inactiva</Badge>}
          </CardTitle>
          <CardDescription>Código temporal de Google Authenticator, Microsoft Authenticator, 1Password u otra app.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!record.totpEnabled && !settingUp && (
            <form action={startTotpSetupAction}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <Button type="submit">
                <ShieldCheck /> Configurar app de autenticación
              </Button>
            </form>
          )}
          {settingUp && qr && (
            <div className="space-y-4">
              {query.error === "codigo" && <Alert variant="destructive">El código no es válido. Verifica la hora del teléfono e intenta de nuevo.</Alert>}
              <ol className="list-decimal space-y-1 pl-5 text-sm">
                <li>Escanea el código QR con tu app de autenticación.</li>
                <li>Escribe el código de 6 dígitos que muestra la app.</li>
              </ol>
              <img src={qr} alt="Código QR para configurar 2FA" width={220} height={220} className="rounded border bg-white p-2" />
              <p className="text-xs text-muted-foreground">
                Clave manual: <code className="break-all font-mono">{secret}</code>
              </p>
              <form action={confirmTotpAction} className="flex gap-2">
                <input type="hidden" name="returnTo" value={returnTo} />
                <Input name="code" inputMode="numeric" maxLength={6} placeholder="000000" className="w-36 text-center tracking-widest" aria-label="Código de verificación" />
                <Button type="submit">Confirmar</Button>
              </form>
            </div>
          )}
          {record.totpEnabled && returnTo === "/perfil" && (
            <form action={disableTotpAction} className="space-y-3">
              <p className="text-sm text-muted-foreground">Para desactivarla confirma tu contraseña y un código vigente.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="dpassword">Contraseña</Label>
                  <Input id="dpassword" name="password" type="password" autoComplete="current-password" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="dcode">Código</Label>
                  <Input id="dcode" name="code" inputMode="numeric" maxLength={6} />
                </div>
              </div>
              <Button type="submit" variant="outline">
                <ShieldOff /> Desactivar
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Passkeys y llaves de seguridad
            <Badge variant={passkeys.length ? "success" : "secondary"}>{passkeys.length}</Badge>
          </CardTitle>
          <CardDescription>Huella, rostro o PIN del equipo, o una llave USB/NFC (FIDO2). Resistentes a phishing.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {passkeys.length > 0 && (
            <ul className="divide-y rounded border text-sm">
              {passkeys.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span>
                    <strong>{p.name}</strong>
                    <span className="block text-xs text-muted-foreground">
                      Registrada {formatSiteDateTime(p.createdAt, timezone)}
                      {p.lastUsedAt ? ` · último uso ${formatSiteDateTime(p.lastUsedAt, timezone)}` : ""}
                    </span>
                  </span>
                  {returnTo === "/perfil" && (
                    <form action={removePasskeyAction} className="flex gap-2">
                      <input type="hidden" name="id" value={p.id} />
                      <Input name="password" type="password" placeholder="Contraseña" className="h-9 w-36" aria-label={`Contraseña para eliminar ${p.name}`} />
                      <Button type="submit" variant="outline" size="sm" aria-label={`Eliminar ${p.name}`}>
                        <Trash2 />
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          <PasskeyRegister />
        </CardContent>
      </Card>

      {strong && (
        <Card>
          <CardHeader>
            <CardTitle>Códigos de recuperación</CardTitle>
          </CardHeader>
          <CardContent>
            <RecoveryCodes remaining={status.recoveryRemaining} hasCodes={totalCodes > 0} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
