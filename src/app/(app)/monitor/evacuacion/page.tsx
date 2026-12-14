import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatSiteDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { StartMusterButton } from "./start-button";

export const metadata = { title: "Evacuación" };
export const dynamic = "force-dynamic";

export default async function EvacuacionPage({ searchParams }: { searchParams: Promise<{ sitio?: string }> }) {
  const user = await requirePagePermission("muster.run");
  const { sitio } = await searchParams;
  const sites = await prisma.site.findMany({
    where: { deletedAt: null, active: true, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
  });
  const site = sites.find((s) => s.id === sitio) ?? sites[0];
  if (!site) redirect("/sin-acceso");
  const [active, inside, history] = await Promise.all([
    prisma.musterEvent.findFirst({ where: { siteId: site.id, closedAt: null }, select: { id: true, startedAt: true } }),
    prisma.accessRecord.count({ where: { siteId: site.id, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null } }),
    prisma.musterEvent.findMany({
      where: { siteId: site.id },
      include: { startedBy: { select: { name: true } }, _count: { select: { checks: true } } },
      orderBy: { startedAt: "desc" },
      take: 15,
    }),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Reporte de evacuación" description="Lista de todas las personas dentro del sitio y pase de lista en el punto de reunión." />
      {sites.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {sites.map((s) => (
            <Link key={s.id} href={`/monitor/evacuacion?sitio=${s.id}`} className={cn(buttonVariants({ variant: s.id === site.id ? "default" : "outline" }))}>
              {s.name}
            </Link>
          ))}
        </div>
      )}
      {active ? (
        <Link href={`/monitor/evacuacion/${active.id}`} className={cn(buttonVariants({ variant: "destructive", size: "xl" }), "h-20 w-full text-xl")}>
          Evacuación en curso desde {formatSiteDateTime(active.startedAt, site.timezone)} · abrir pase de lista
        </Link>
      ) : (
        <>
          <p className="text-lg">
            Personas con entrada abierta ahora en {site.name}: <span className="font-bold">{inside}</span>
          </p>
          <StartMusterButton siteId={site.id} siteName={site.name} />
        </>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Evacuaciones anteriores</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin registros.</p>
          ) : (
            <ul className="divide-y text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/monitor/evacuacion/${h.id}`} className="font-medium text-primary hover:underline">
                    {formatSiteDateTime(h.startedAt, site.timezone)}
                  </Link>
                  <span className="text-muted-foreground">
                    {h._count.checks} personas · {h.startedBy.name}
                  </span>
                  <Badge variant={h.closedAt ? "secondary" : "destructive"}>{h.closedAt ? "Cerrada" : "En curso"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
