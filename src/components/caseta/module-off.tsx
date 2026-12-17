import Link from "next/link";
import { ArrowLeft, PowerOff } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** Aviso de función desactivada por la configuración de módulos (la acción tampoco la acepta el servidor). */
export function ModuleOff({ title, reason, back = "/caseta" }: { title: string; reason: string; back?: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6" data-testid="module-off">
      <Link href={back} className={buttonVariants({ variant: "outline", size: "lg" })}>
        <ArrowLeft /> Atrás
      </Link>
      <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center">
        <PowerOff className="size-12 text-muted-foreground" />
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-muted-foreground">Esta función no está disponible en esta caseta.</p>
        {reason && <p className="text-sm">{reason}</p>}
        <p className="text-xs text-muted-foreground">La configura el responsable de seguridad o el administrador.</p>
      </div>
    </div>
  );
}
