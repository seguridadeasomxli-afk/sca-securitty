import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo } from "@/components/app/brand-logo";

export const metadata: Metadata = { title: "Política de divulgación de vulnerabilidades" };

/** Política pública referida desde security.txt (SEC-026). */
export default function DisclosurePolicyPage() {
  const contact = process.env.SCA_SECURITY_CONTACT || "el contacto indicado en /.well-known/security.txt";
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-sm leading-6 sm:pt-12">
      <BrandLogo width={140} className="mb-6" />
      <h1 className="text-2xl font-semibold">Política de divulgación de vulnerabilidades</h1>
      <p>
        Agradecemos los reportes de buena fe sobre fallas de seguridad en el Sistema de Control de Accesos. Escríbenos a{" "}
        <strong>{contact}</strong> con la descripción, los pasos para reproducirla y el impacto que observaste.
      </p>
      <h2 className="text-lg font-semibold">Qué esperar</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Acuse de recibo en un máximo de 3 días hábiles.</li>
        <li>Evaluación inicial y severidad (CVSS 3.1) en un máximo de 10 días hábiles.</li>
        <li>Corrección según severidad: crítica 7 días, alta 30, media 90, baja en la siguiente versión.</li>
        <li>Te avisamos cuando esté corregida y, si lo deseas, te damos crédito.</li>
      </ul>
      <h2 className="text-lg font-semibold">Reglas</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>No accedas, modifiques ni conserves datos de terceros más allá de lo mínimo para demostrar la falla.</li>
        <li>No realices pruebas de denegación de servicio, ingeniería social ni pruebas físicas en las casetas.</li>
        <li>Da un plazo razonable para corregir antes de publicar.</li>
      </ul>
      <p>Si sigues estas reglas no emprenderemos acciones legales por tu investigación.</p>
      <Link href="/login" className="underline">
        Volver
      </Link>
    </main>
  );
}
