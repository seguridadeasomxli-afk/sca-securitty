import Link from "next/link";
import { CheckCheck } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatSiteDateTime, DEFAULT_TIMEZONE } from "@/lib/time";
import { cn } from "@/lib/utils";
import { markAllReadAction } from "./actions";
import { ConfirmArrivalButton } from "./confirm-button";

export const metadata = { title: "Notificaciones" };
export const dynamic = "force-dynamic";

export default async function NotificacionesPage() {
  const user = await requirePagePermission();
  const items = await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 100 });
  const recordIds = items.map((n) => new URL(n.link ?? "/", "http://x").searchParams.get("registro")).filter((x): x is string => !!x);
  const records = await prisma.accessRecord.findMany({
    where: { id: { in: recordIds } },
    select: { id: true, hostConfirmedAt: true, status: true, site: { select: { timezone: true } } },
  });
  const byId = new Map(records.map((r) => [r.id, r]));
  const tz = records[0]?.site.timezone ?? DEFAULT_TIMEZONE;
  const unread = items.filter((n) => !n.readAt).length;

  return (
    <>
      <PageHeader
        title="Notificaciones"
        description={unread ? `${unread} sin leer` : "Estás al día."}
        actions={
          unread > 0 ? (
            <form action={markAllReadAction}>
              <Button variant="outline">
                <CheckCheck /> Marcar todas como leídas
              </Button>
            </form>
          ) : null
        }
      />
      <Card className="divide-y">
        {items.length === 0 && <p className="p-8 text-center text-muted-foreground">No tienes notificaciones.</p>}
        {items.map((n) => {
          const recId = new URL(n.link ?? "/", "http://x").searchParams.get("registro");
          const rec = recId ? byId.get(recId) : undefined;
          return (
            <div key={n.id} className={cn("flex flex-wrap items-start gap-4 p-4", !n.readAt && "bg-primary/5")}>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {!n.readAt && <Badge className="mr-2">Nueva</Badge>}
                  {n.title}
                </p>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatSiteDateTime(n.createdAt, tz)}</p>
              </div>
              {rec && rec.status === "OPEN" && !rec.hostConfirmedAt && <ConfirmArrivalButton recordId={rec.id} />}
              {rec?.hostConfirmedAt && <Badge variant="success">Confirmada</Badge>}
              {!rec && n.link && !n.link.startsWith("/notificaciones") && (
                <Link href={n.link} className="text-sm text-primary hover:underline">
                  Ver
                </Link>
              )}
            </div>
          );
        })}
      </Card>
    </>
  );
}
