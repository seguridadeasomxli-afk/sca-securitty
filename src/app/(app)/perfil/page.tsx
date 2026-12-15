import { MfaPanel } from "@/components/app/mfa/mfa-panel";
import { PageHeader } from "@/components/app/page-header";
import { SessionsPanel } from "@/components/app/sessions-panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { DEFAULT_TIMEZONE } from "@/lib/time";
import { PasswordForm } from "./password-form";
import { PinForm } from "./pin-form";

export const metadata = { title: "Mi perfil" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ "2fa"?: string; error?: string; passkey?: string; sesiones?: string }> }) {
  const user = await requirePagePermission();
  const sp = await searchParams;
  const record = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    include: { sites: { include: { site: true } }, checkpoints: { include: { checkpoint: { include: { site: true } } } } },
  });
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
            <CardTitle>Cambiar contraseña</CardTitle>
          </CardHeader>
          <CardContent>
            <PasswordForm />
          </CardContent>
        </Card>
      </div>
      {user.permissions.has("access.entry.create") && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>PIN de caseta</CardTitle>
          </CardHeader>
          <CardContent>
            <PinForm hasPin={!!record.pinHash} locked={record.pinFailedCount >= 5} />
          </CardContent>
        </Card>
      )}
      <div className="mt-6">
        <SessionsPanel userId={user.id} currentSid={user.sid} timezone={record.sites[0]?.site.timezone ?? DEFAULT_TIMEZONE} notice={sp.sesiones} />
      </div>
      <h2 className="mb-3 mt-8 text-lg font-semibold" id="segundo-factor">
        Verificación en dos pasos
      </h2>
      <MfaPanel userId={user.id} timezone={record.sites[0]?.site.timezone ?? DEFAULT_TIMEZONE} returnTo="/perfil" query={sp} />
    </>
  );
}
