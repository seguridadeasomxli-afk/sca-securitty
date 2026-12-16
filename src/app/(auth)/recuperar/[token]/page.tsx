import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { isResetTokenValid } from "@/lib/auth/password-reset";
import { RecoveryShell } from "../shell";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Nueva contraseña", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Enlace del correo (SEC-011): vigente 15 min y de un solo uso. */
export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = await isResetTokenValid(token);
  return (
    <RecoveryShell title="Crea tu contraseña nueva" description="Mínimo 12 caracteres. Puedes usar una frase.">
      {valid ? (
        <ResetForm token={token} />
      ) : (
        <div className="space-y-4">
          <Alert variant="destructive" data-testid="reset-expired">
            El enlace venció o ya se usó.
          </Alert>
          <Link href="/recuperar" className="block text-center text-sm underline">
            Pedir un enlace nuevo
          </Link>
        </div>
      )}
    </RecoveryShell>
  );
}
