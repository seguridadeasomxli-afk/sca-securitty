import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Sin acceso" };

export default function NoAccessPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-20 text-center">
      <ShieldAlert className="size-14 text-destructive" />
      <h1 className="text-2xl font-bold">No tienes acceso a esta sección</h1>
      <p className="text-muted-foreground">
        Tu rol no incluye el permiso necesario. Si lo requieres para tu función, solicítalo al Responsable de Seguridad.
      </p>
      <Link href="/" className={buttonVariants()}>
        Volver al inicio
      </Link>
    </div>
  );
}
