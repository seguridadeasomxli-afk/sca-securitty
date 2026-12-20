import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { reauthRequirements, safeNext } from "@/lib/auth/reauth";
import { getSessionUser, MFA_ENROLL_PATH } from "@/lib/auth/session";
import { BrandLogo } from "@/components/app/brand-logo";
import { ConfirmForm, StartDownload } from "./confirm-form";

export const metadata: Metadata = { title: "Confirma tu identidad" };
export const dynamic = "force-dynamic";

/**
 * Reautenticación para acciones sensibles (SEC-021, D-S19): cambios de permisos y usuarios,
 * lista restringida, liberación remota, exportaciones, privacidad y configuración.
 */
export default async function ConfirmIdentityPage({ searchParams }: { searchParams: Promise<{ next?: string; volver?: string; listo?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mfaPending) redirect(MFA_ENROLL_PATH);
  const sp = await searchParams;
  const next = safeNext(sp.next);
  const back = safeNext(sp.volver, next.startsWith("/api/") ? "/" : next);

  if (sp.listo === "1" && next.startsWith("/api/")) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6 sm:pt-16">
        <BrandLogo width={140} className="mb-6" />
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <ShieldCheck className="size-6 text-brand-verde" /> Identidad confirmada
        </h1>
        <Alert variant="success">La descarga comenzará en un momento.</Alert>
        <StartDownload href={next} />
        <Link href={back} className={buttonVariants({ variant: "outline" })}>
          Volver
        </Link>
      </main>
    );
  }

  const req = await reauthRequirements(user.id);
  return (
    <main className="mx-auto max-w-md space-y-4 p-6 sm:pt-16">
        <BrandLogo width={140} className="mb-6" />
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <ShieldCheck className="size-6 text-brand-verde" /> Confirma tu identidad
        </h1>
        <p className="text-sm text-muted-foreground">
          {user.name} · {user.roleName}
        </p>
      </div>
      <Alert>
        Vas a realizar una acción sensible. Por seguridad confirma que eres tú; la confirmación dura 15 minutos.
      </Alert>
      <ConfirmForm next={next} back={back} askCode={req.code} passkey={req.passkey} />
      <Link href={back} className="block text-center text-sm text-muted-foreground underline">
        Cancelar
      </Link>
    </main>
  );
}
