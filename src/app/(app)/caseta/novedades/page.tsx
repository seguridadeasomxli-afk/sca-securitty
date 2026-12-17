import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { evidenceUrl } from "@/lib/storage";
import { formatSiteDateTime } from "@/lib/time";
import { casetaContext } from "../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { ShiftLogForm } from "./shift-log-form";

export const metadata = { title: "Novedades del turno" };
export const dynamic = "force-dynamic";

export default async function NovedadesPage() {
  const user = await requirePagePermission("shift.log");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("shift_log.create") && !cfg.on("shift_log.view")) return <ModuleOff title="Novedades no disponibles" reason={cfg.reason("shift_log.create")} />;
  const since = new Date(Date.now() - 24 * 3600_000);
  const entries = await prisma.shiftLogEntry.findMany({
    where: { checkpointId: checkpoint.id, createdAt: { gte: since } },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const photos = await prisma.evidence.findMany({
    where: { entityType: "ShiftLogEntry", entityId: { in: entries.map((e) => e.id) }, kind: "LOG_PHOTO", purgedAt: null },
    select: { id: true, entityId: true },
    orderBy: { createdAt: "asc" },
  });
  const byEntry = new Map<string, string[]>();
  for (const p of photos) byEntry.set(p.entityId, [...(byEntry.get(p.entityId) ?? []), evidenceUrl(p.id, user.id)]);
  const tz = checkpoint.site.timezone;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Novedades del turno"
        description={`${checkpoint.name} · ${checkpoint.site.name}. Bitácora de hechos relevantes; se incluye en la entrega de turno.`}
        actions={
          <Link href="/caseta" className={buttonVariants({ variant: "outline" })}>
            Volver a caseta
          </Link>
        }
      />
      {cfg.on("shift_log.create") && <ShiftLogForm checkpointId={checkpoint.id} />}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Últimas 24 horas</CardTitle>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin novedades registradas.</p>
          ) : (
            <ul className="divide-y" data-testid="shift-log">
              {entries.map((e) => (
                <li key={e.id} className="space-y-2 py-3">
                  <p className="text-xs text-muted-foreground">
                    {formatSiteDateTime(e.createdAt, tz)} · {e.user.name}
                  </p>
                  <p className="whitespace-pre-wrap">{e.text}</p>
                  {(byEntry.get(e.id) ?? []).length > 0 && (
                    <div className="flex gap-2">
                      {byEntry.get(e.id)!.map((u) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt="Foto de la novedad" className="size-24 rounded-md object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
