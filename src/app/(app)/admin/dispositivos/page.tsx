import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatSiteDateTime } from "@/lib/time";
import { EnrollThisTablet, RevokeDeviceButton } from "./device-client";

export const metadata = { title: "Tabletas de caseta" };

/**
 * Tabletas registradas (SEC-005, D-S15): un supervisor registra la tableta desde la propia
 * tableta (su sesión con segundo factor es la aprobación) y puede revocarla desde aquí.
 */
export default async function DevicesPage() {
  const user = await requirePagePermission("devices.manage");
  const siteWhere = user.siteIds === null ? {} : { siteId: { in: user.siteIds } };
  const [checkpoints, devices] = await Promise.all([
    prisma.checkpoint.findMany({ where: { active: true, deletedAt: null, ...siteWhere }, include: { site: { select: { name: true } } }, orderBy: [{ site: { name: "asc" } }, { code: "asc" }] }),
    prisma.device.findMany({
      where: { enrolledAt: { not: null }, checkpoint: siteWhere },
      include: {
        checkpoint: { select: { name: true, site: { select: { name: true, timezone: true } } } },
        enrolledBy: { select: { name: true } },
        revokedBy: { select: { name: true } },
        _count: { select: { outages: true } },
      },
      orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { enrolledAt: "desc" }],
      take: 200,
    }),
  ]);
  return (
    <>
      <PageHeader title="Tabletas de caseta" description="Solo las tabletas registradas permiten a los oficiales iniciar sesión (con PIN) y sincronizar registros capturados sin conexión." />
      <EnrollThisTablet checkpoints={checkpoints.map((c) => ({ id: c.id, label: `${c.site.name} · ${c.name}` }))} />
      <Card className="mt-6 p-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tableta</TableHead>
              <TableHead>Caseta</TableHead>
              <TableHead>Registrada</TableHead>
              <TableHead>Último contacto</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {devices.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  Aún no hay tabletas registradas.
                </TableCell>
              </TableRow>
            )}
            {devices.map((d) => {
              const tz = d.checkpoint.site.timezone;
              return (
                <TableRow key={d.id} data-testid="device-row">
                  <TableCell className="font-medium">
                    {d.name}
                    <div className="font-mono text-xs text-muted-foreground">{d.identifier}</div>
                  </TableCell>
                  <TableCell>
                    {d.checkpoint.site.name} · {d.checkpoint.name}
                  </TableCell>
                  <TableCell className="text-sm">
                    {d.enrolledAt && formatSiteDateTime(d.enrolledAt, tz)}
                    <div className="text-xs text-muted-foreground">por {d.enrolledBy?.name ?? "—"}</div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {d.lastSeenAt ? formatSiteDateTime(d.lastSeenAt, tz) : "—"}
                    {d._count.outages > 0 && <div className="text-xs text-muted-foreground">{d._count.outages} corte(s) de conexión</div>}
                  </TableCell>
                  <TableCell>
                    {d.revokedAt ? (
                      <div>
                        <Badge variant="destructive">Revocada</Badge>
                        <div className="text-xs text-muted-foreground">
                          {formatSiteDateTime(d.revokedAt, tz)} · {d.revokedBy?.name ?? "—"} · {d.revokedReason}
                        </div>
                      </div>
                    ) : (
                      <Badge variant="success">Activa</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{!d.revokedAt && <RevokeDeviceButton id={d.id} name={d.name} />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
