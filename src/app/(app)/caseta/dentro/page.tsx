import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can, requirePagePermission } from "@/lib/auth/session";
import { insideCounts, insideNow } from "@/lib/access/queries";
import { PERSON_TYPE } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { currentCheckpoint } from "../checkpoint";
import { InsideList } from "../inside-list";

export const dynamic = "force-dynamic";
const TYPES = ["EMPLOYEE", "VISITOR", "CONTRACTOR", "SUPPLIER", "DRIVER"];

export default async function DentroPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string }> }) {
  const user = await requirePagePermission("inside.view");
  const { checkpoint } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  const { q, tipo } = await searchParams;
  const type = TYPES.includes(tipo ?? "") ? tipo : undefined;
  const [rows, counts] = await Promise.all([insideNow(checkpoint.siteId, { q, personType: type }), insideCounts(checkpoint.siteId)]);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const href = (t?: string) => `/caseta/dentro?${new URLSearchParams({ ...(t ? { tipo: t } : {}), ...(q ? { q } : {}) })}`;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Dentro ahora · {checkpoint.site.name}</h1>
          <p className="text-sm text-muted-foreground">Semáforo de permanencia: verde normal, ámbar cerca del límite, rojo sobreestancia.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={href()} className={cn(buttonVariants({ variant: type ? "outline" : "default" }))}>
          Todos ({total})
        </Link>
        {TYPES.map((t) => (
          <Link key={t} href={href(t)} className={cn(buttonVariants({ variant: type === t ? "default" : "outline" }))}>
            {PERSON_TYPE[t]} ({counts[t] ?? 0})
          </Link>
        ))}
      </div>
      <form>
        {type && <input type="hidden" name="tipo" value={type} />}
        <Input name="q" defaultValue={q} placeholder="Buscar por nombre, empresa, gafete o nº de empleado" className="h-12 text-base" />
      </form>
      <InsideList rows={rows} timezone={checkpoint.site.timezone} linkBase={can(user, "access.exit.create") ? "/caseta/salida" : undefined} />
    </div>
  );
}
