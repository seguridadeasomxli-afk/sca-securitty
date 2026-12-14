/* eslint-disable @next/next/no-img-element */
import QRCode from "qrcode";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requirePagePermission } from "@/lib/auth/session";
import { totpUri } from "@/lib/auth/totp";
import { decrypt } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { confirmTotpAction, disableTotpAction, startTotpSetupAction } from "./actions";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Mi perfil" };

const RECOMMENDED_2FA = new Set(["SUPERADMIN", "SECURITY_MANAGER"]);

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ "2fa"?: string; error?: string }> }) {
  const user = await requirePagePermission();
  const sp = await searchParams;
  const record = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    include: { sites: { include: { site: true } }, checkpoints: { include: { checkpoint: { include: { site: true } } } } },
  });
  const settingUp = sp["2fa"] === "configurar" && !record.totpEnabled && !!record.totpSecret;
  let qr: string | null = null;
  let secret: string | null = null;
  if (settingUp) {
    secret = decrypt(record.totpSecret!);
    qr = await QRCode.toDataURL(totpUri(secret, record.username), { margin: 1, width: 220 });
  }

  return (
    <>
      <PageHeader title="Mi perfil y seguridad" description={`${record.name} · ${user.roleName}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Datos de la cuenta</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Usuario:</span> {record.username}
            </p>
            <p>
              <span className="text-muted-foreground">Correo:</span> {record.email}
            </p>
            <p>
              <span className="text-muted-foreground">Sitios:</span>{" "}
              {user.siteIds === null ? "Toda la organización" : record.sites.map((s) => s.site.name).join(", ") || "—"}
            </p>
            {record.checkpoints.length > 0 && (
              <p>
                <span className="text-muted-foreground">Casetas:</span>{" "}
                {record.checkpoints.map((c) => `${c.checkpoint.site.name} · ${c.checkpoint.name}`).join(", ")}
              </p>
            )}
            <p>
              <span className="text-muted-foreground">Cierre por inactividad:</span> {user.idleMinutes} min
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Verificación en dos pasos (2FA)
              {record.totpEnabled ? <Badge variant="success">Activa</Badge> : <Badge variant="secondary">Inactiva</Badge>}
            </CardTitle>
            <CardDescription>Código temporal de una app como Google Authenticator, Microsoft Authenticator o 1Password.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {sp["2fa"] === "activado" && <Alert variant="success">2FA activado. Se pedirá el código en cada inicio de sesión.</Alert>}
            {sp["2fa"] === "desactivado" && <Alert>2FA desactivado.</Alert>}
            {sp.error === "desactivar" && <Alert variant="destructive">Contraseña o código incorrectos.</Alert>}
            {!record.totpEnabled && !settingUp && (
              <>
                {RECOMMENDED_2FA.has(user.roleKey) && (
                  <Alert variant="warning">Tu rol tiene acceso amplio: se recomienda activar 2FA.</Alert>
                )}
                <form action={startTotpSetupAction}>
                  <Button type="submit">
                    <ShieldCheck /> Activar 2FA
                  </Button>
                </form>
              </>
            )}
            {settingUp && qr && (
              <div className="space-y-4">
                {sp.error === "codigo" && <Alert variant="destructive">El código no es válido. Verifica la hora del teléfono e intenta de nuevo.</Alert>}
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  <li>Escanea el código QR con tu app de autenticación.</li>
                  <li>Escribe el código de 6 dígitos que muestra la app.</li>
                </ol>
                <img src={qr} alt="Código QR para configurar 2FA" width={220} height={220} className="rounded border bg-white p-2" />
                <p className="text-xs text-muted-foreground">
                  Clave manual: <code className="break-all font-mono">{secret}</code>
                </p>
                <form action={confirmTotpAction} className="flex gap-2">
                  <Input name="code" inputMode="numeric" maxLength={6} placeholder="000000" className="w-36 text-center tracking-widest" aria-label="Código de verificación" />
                  <Button type="submit">Confirmar</Button>
                </form>
              </div>
            )}
            {record.totpEnabled && (
              <form action={disableTotpAction} className="space-y-3">
                <p className="text-sm text-muted-foreground">Para desactivar 2FA confirma tu contraseña y un código vigente.</p>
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
                  <ShieldOff /> Desactivar 2FA
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cambiar contraseña</CardTitle>
          </CardHeader>
          <CardContent>
            <PasswordForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
