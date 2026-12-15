import { notFound } from "next/navigation";
import { KeyRound, LockOpen, LogOut, UserX } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { RecordHistory } from "@/components/app/record-history";
import { UserForm } from "@/components/app/user-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { activeSessions } from "@/lib/auth/sessions";
import { prisma } from "@/lib/db";
import { loadUserFormData } from "@/lib/users/form-data";
import { saveUserAction, userOpAction } from "../actions";

export const metadata = { title: "Editar usuario" };

const DONE: Record<string, string> = {
  unlock: "Cuenta desbloqueada.",
  reset2fa: "2FA restablecido: el usuario deberá configurarlo de nuevo.",
  signout: "Se cerraron todas las sesiones del usuario.",
  resetpin: "PIN de caseta eliminado: el oficial deberá definir uno nuevo (entrando con su contraseña en una tableta registrada).",
};

export default async function EditUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ hecho?: string; error?: string }>;
}) {
  const actor = await requirePagePermission("users.manage");
  const { id } = await params;
  const sp = await searchParams;
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null, ...(actor.siteIds ? { sites: { some: { siteId: { in: actor.siteIds } } } } : {}) },
    include: { sites: true, checkpoints: true, _count: { select: { webauthnCredentials: true } } },
  });
  if (!user) notFound();
  const data = await loadUserFormData(actor);
  const locked = (!!user.lockedUntil && user.lockedUntil > new Date()) || user.pinFailedCount >= 5;
  const sessions = await activeSessions(id);

  return (
    <>
      <PageHeader
        title={user.name}
        description={`Usuario ${user.username}`}
        actions={
          <>
            {locked && (
              <form action={userOpAction.bind(null, id, "unlock")}>
                <Button variant="outline" type="submit">
                  <LockOpen /> Desbloquear
                </Button>
              </form>
            )}
            {sessions.length > 0 && (
              <form action={userOpAction.bind(null, id, "signout")}>
                <Button variant="outline" type="submit">
                  <LogOut /> Cerrar sesiones ({sessions.length})
                </Button>
              </form>
            )}
            {user.pinHash && (
              <form action={userOpAction.bind(null, id, "resetpin")}>
                <Button variant="outline" type="submit">
                  <KeyRound /> Restablecer PIN
                </Button>
              </form>
            )}
            {(user.totpEnabled || user._count.webauthnCredentials > 0) && (
              <form action={userOpAction.bind(null, id, "reset2fa")}>
                <Button variant="outline" type="submit">
                  <KeyRound /> Restablecer 2FA
                </Button>
              </form>
            )}
            {id !== actor.id && (
              <form action={userOpAction.bind(null, id, "deactivate")}>
                <Button variant="destructive" type="submit">
                  <UserX /> Dar de baja
                </Button>
              </form>
            )}
          </>
        }
      />
      {sp.hecho && DONE[sp.hecho] && <Alert variant="success" className="mb-4">{DONE[sp.hecho]}</Alert>}
      {sp.error && <Alert variant="destructive" className="mb-4">{sp.error}</Alert>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-6">
          <UserForm
            action={saveUserAction.bind(null, id)}
            {...data}
            initial={{
              name: user.name,
              username: user.username,
              email: user.email,
              roleId: user.roleId,
              employeeId: user.employeeId ?? "",
              active: user.active,
              siteIds: user.sites.map((s) => s.siteId),
              checkpointIds: user.checkpoints.map((c) => c.checkpointId),
            }}
            isNew={false}
          />
        </Card>
        {actor.permissions.has("audit.view") && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historial</CardTitle>
            </CardHeader>
            <CardContent>
              <RecordHistory entityType="User" entityId={id} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
