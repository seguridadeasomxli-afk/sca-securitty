import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, LogOut, ShieldAlert } from "lucide-react";
import { MfaPanel } from "@/components/app/mfa/mfa-panel";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { mfaStatus } from "@/lib/auth/mfa";
import { getSessionUser } from "@/lib/auth/session";
import { DEFAULT_TIMEZONE } from "@/lib/time";
import { logoutAction } from "@/app/(app)/actions";

export const metadata: Metadata = { title: "Configura la verificación en dos pasos" };
export const dynamic = "force-dynamic";

/**
 * Inscripción obligatoria del segundo factor (SEC-007). Fuera del área autenticada para que
 * el usuario sin factor no vea ni use nada más; toda otra página lo redirige aquí.
 */
export default async function MfaEnrollPage({ searchParams }: { searchParams: Promise<{ "2fa"?: string; error?: string; passkey?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const status = await mfaStatus(user.id);
  const enrolled = status.totp || status.webauthn > 0;
  if (!user.mfaPending && !enrolled) redirect("/");
  async function logout() {
    "use server";
    await logoutAction("salida");
  }
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <ShieldAlert className="size-6 text-primary" /> Verificación en dos pasos
          </h1>
          <p className="text-sm text-muted-foreground">
            {user.name} · {user.roleName}
          </p>
        </div>
        <form action={logout}>
          <Button type="submit" variant="ghost" size="sm">
            <LogOut /> Salir
          </Button>
        </form>
      </div>
      {!enrolled ? (
        <Alert variant="warning">
          Tu rol tiene acceso a información sensible: antes de continuar debes activar un segundo factor. Usa una app de
          autenticación en tu teléfono o una passkey de este equipo.
        </Alert>
      ) : (
        <Alert variant="success">
          Segundo factor activo. {status.recoveryRemaining === 0 ? "Genera tus códigos de recuperación y guárdalos antes de continuar." : "Ya puedes continuar."}
        </Alert>
      )}
      <MfaPanel userId={user.id} timezone={DEFAULT_TIMEZONE} returnTo="/seguridad/inscripcion" query={sp} />
      {enrolled && (
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          Continuar <ArrowRight />
        </Link>
      )}
    </main>
  );
}
