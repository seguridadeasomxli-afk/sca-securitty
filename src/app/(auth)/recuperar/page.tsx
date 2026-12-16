import type { Metadata } from "next";
import { RecoveryShell } from "./shell";
import { RequestForm } from "./request-form";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <RecoveryShell title="¿Olvidaste tu contraseña?" description="Te enviaremos un enlace a tu correo registrado para crear una nueva.">
      <RequestForm />
    </RecoveryShell>
  );
}
