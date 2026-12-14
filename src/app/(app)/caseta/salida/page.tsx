import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Search } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/lib/auth/session";
import { insideNow } from "@/lib/access/queries";
import { currentCheckpoint } from "../checkpoint";
import { InsideList } from "../inside-list";

export const dynamic = "force-dynamic";

export default async function SalidaPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePagePermission("access.exit.create");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { q } = await searchParams;
  const rows = await insideNow(checkpoint.siteId, { q, take: 60 });
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Registrar salida</h1>
          <p className="text-sm text-muted-foreground">Busca a la persona o escanea su gafete en la pantalla principal. Empleados: salida rápida escaneando su gafete.</p>
        </div>
      </div>
      <form className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} autoFocus placeholder="Nombre, empresa, folio de gafete, nº de empleado o identificación" className="h-14 pl-12 text-lg" autoComplete="off" />
        </div>
        <Button size="lg" className="h-14">
          Buscar
        </Button>
      </form>
      <InsideList rows={rows} timezone={checkpoint.site.timezone} linkBase="/caseta/salida" />
    </div>
  );
}
