import type { Prisma } from "@prisma/client";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { fuelLabel } from "@/lib/labels";
import { formatDuration, formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { isTripOverdue, normalizePlate } from "@/lib/vehicles/rules";
import { PAGE_SIZE, pageHref, recordFilters } from "../filters";
import { RecordsTabs } from "../records-tabs";

export const metadata = { title: "Registros de utilitarios" };
export const dynamic = "force-dynamic";

type SP = { sitio?: string; desde?: string; hasta?: string; estado?: string; q?: string; page?: string };

export default async function UtilityRecordsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePagePermission("records.view");
  const sp = await searchParams;
  const { sites, siteIds, range, page } = await recordFilters(user, sp);
  const q = sp.q?.trim();
  const where: Prisma.UtilityTripWhereInput = {
    deletedAt: null,
    siteId: { in: siteIds },
    departedAt: range,
    ...(sp.estado === "fuera" ? { status: "OPEN" } : sp.estado === "regreso" ? { status: "CLOSED" } : {}),
    ...(q
      ? {
          OR: [
            ...(normalizePlate(q) ? [{ vehicle: { plate: { contains: normalizePlate(q) } } }] : []),
            { vehicle: { economicNumber: { contains: q, mode: "insensitive" } } },
            { destination: { contains: q, mode: "insensitive" } },
            { responsibleEmployee: { fullName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.utilityTrip.count({ where }),
    prisma.utilityTrip.findMany({
      where,
      include: { site: true, vehicle: true, responsibleEmployee: true, departureCheckpoint: true, returnCheckpoint: true },
      orderBy: { departedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const now = new Date();

  return (
    <>
      <PageHeader title="Registros de acceso" description="Salidas y regresos de utilitarios de la empresa (kilometraje y combustible)." />
      <RecordsTabs current="/registros/utilitarios" sp={sp} />
      <form className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <NativeSelect name="sitio" defaultValue={sp.sitio ?? ""} aria-label="Sitio">
          <option value="">Todos los sitios</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <Input type="date" name="desde" defaultValue={sp.desde} aria-label="Desde" />
        <Input type="date" name="hasta" defaultValue={sp.hasta} aria-label="Hasta" />
        <NativeSelect name="estado" defaultValue={sp.estado ?? ""} aria-label="Estado">
          <option value="">Todos</option>
          <option value="fuera">Fuera</option>
          <option value="regreso">Regresaron</option>
        </NativeSelect>
        <Input name="q" defaultValue={sp.q} placeholder="Económico, placas, destino, responsable" />
        <Button type="submit">Filtrar</Button>
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Utilitario</TableHead>
              <TableHead>Responsable / destino</TableHead>
              <TableHead>Salida</TableHead>
              <TableHead>Regreso</TableHead>
              <TableHead>Km</TableHead>
              <TableHead>Combustible</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  Sin registros con esos filtros.
                </TableCell>
              </TableRow>
            )}
            {rows.map((t) => {
              const tz = t.site.timezone;
              const overdue = t.status === "OPEN" && isTripOverdue(t.expectedReturnAt, now);
              const late = t.returnedAt && t.expectedReturnAt && t.returnedAt > t.expectedReturnAt;
              return (
                <TableRow key={t.id}>
                  <TableCell>
                    <span className="font-medium">{t.vehicle.economicNumber ?? t.vehicle.plate}</span>
                    <div className="text-xs text-muted-foreground">
                      {t.vehicle.plate} · {[t.vehicle.make, t.vehicle.model].filter(Boolean).join(" ")} · {t.site.name}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.responsibleEmployee.fullName}
                    <div className="text-xs text-muted-foreground">
                      {t.destination} · autorizó {t.authorizedBy}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {formatSiteDateTime(t.departedAt, tz)}
                    <div className="text-xs text-muted-foreground">
                      {t.departureCheckpoint.name}
                      {t.expectedReturnAt ? ` · regreso previsto ${formatSiteTime(t.expectedReturnAt, tz)}` : ""}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {t.returnedAt ? (
                      <>
                        {formatSiteDateTime(t.returnedAt, tz)}
                        <div className="text-xs text-muted-foreground">{formatDuration(t.returnedAt.getTime() - t.departedAt.getTime())} fuera</div>
                        {late && <Badge variant="warning">Regreso tardío</Badge>}
                      </>
                    ) : (
                      <Badge variant={overdue ? "destructive" : "secondary"}>{overdue ? "Vencido" : "Fuera"}</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {t.odometerOut.toLocaleString("es-MX")}
                    {t.odometerIn !== null ? ` → ${t.odometerIn.toLocaleString("es-MX")} (${(t.odometerIn - t.odometerOut).toLocaleString("es-MX")} km)` : ""}
                  </TableCell>
                  <TableCell className="text-sm">
                    {fuelLabel(t.fuelOut)}
                    {t.fuelIn !== null ? ` → ${fuelLabel(t.fuelIn)}` : ""}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      <Pagination page={page} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} total={total} makeHref={pageHref("/registros/utilitarios", sp)} />
    </>
  );
}
