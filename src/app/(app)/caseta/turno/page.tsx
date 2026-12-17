import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { handoverSummary } from "@/lib/shift/service";
import { formatSiteDateTime } from "@/lib/time";
import { casetaContext } from "../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { HandoverForm } from "./handover-form";
import { SummaryView } from "./summary-view";

export const metadata = { title: "Entrega de turno" };
export const dynamic = "force-dynamic";

export default async function TurnoPage() {
  const user = await requirePagePermission("shift.handover");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("shift.handover.give")) return <ModuleOff title="Entrega de turno no disponible" reason={cfg.reason("shift.handover.give")} />;
  const tz = checkpoint.site.timezone;
  const [summary, history] = await Promise.all([
    handoverSummary(checkpoint.id),
    prisma.shiftHandover.findMany({
      where: { checkpointId: checkpoint.id },
      include: { outgoingUser: { select: { name: true } }, incomingUser: { select: { name: true } }, shift: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Cierre y entrega de turno"
        description={`${checkpoint.name} · ${checkpoint.site.name}`}
        actions={
          <>
            <Link href="/caseta/novedades" className={buttonVariants({ variant: "outline" })}>
              Novedades
            </Link>
            <Link href="/caseta" className={buttonVariants({ variant: "outline" })}>
              Volver a caseta
            </Link>
          </>
        }
      />
      <SummaryView s={summary} tz={tz} />
      <HandoverForm checkpointId={checkpoint.id} outgoingName={user.name} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Entregas anteriores</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin entregas registradas en esta caseta.</p>
          ) : (
            <ul className="divide-y text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/caseta/turno/${h.id}`} className="font-medium text-primary hover:underline">
                    {formatSiteDateTime(h.createdAt, tz)}
                  </Link>
                  <span className="text-muted-foreground">
                    {h.shift?.name ?? "Sin turno"} · {h.outgoingUser.name} → {h.incomingUser?.name ?? "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
