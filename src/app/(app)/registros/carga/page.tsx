import Link from "next/link";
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
import { ACCESS_STATUS } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { normalizePlate } from "@/lib/vehicles/rules";
import { PAGE_SIZE, STATUS_VARIANT, pageHref, recordFilters } from "../filters";
import { RecordsTabs } from "../records-tabs";

export const metadata = { title: "Registros de carga" };
export const dynamic = "force-dynamic";

type SP = { sitio?: string; desde?: string; hasta?: string; movimiento?: string; estatus?: string; q?: string; page?: string };

export default async function CargoRecordsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePagePermission("records.view");
  const sp = await searchParams;
  const { sites, siteIds, range, page } = await recordFilters(user, sp);
  const movements = await prisma.movementType.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const q = sp.q?.trim();
  const norm = q ? normalizePlate(q) : "";
  const where: Prisma.CargoAccessWhereInput = {
    deletedAt: null,
    siteId: { in: siteIds },
    entryAt: range,
    ...(movements.some((m) => m.code === sp.movimiento) ? { movementType: { code: sp.movimiento } } : {}),
    ...(sp.estatus && ACCESS_STATUS[sp.estatus] ? { status: sp.estatus as Prisma.EnumAccessStatusFilter["equals"] } : {}),
    ...(q
      ? {
          OR: [
            ...(norm ? [{ tractorPlate: { contains: norm } }, { entryTrailerPlate: { contains: norm } }, { containerNumber: { contains: norm } }] : []),
            { tractorEconomic: { contains: q, mode: "insensitive" } },
            { entryTrailerEconomic: { contains: q, mode: "insensitive" } },
            { exitTrailerEconomic: { contains: q, mode: "insensitive" } },
            { shipmentCode: { contains: q, mode: "insensitive" } },
            { driverName: { contains: q, mode: "insensitive" } },
            { carrierSnapshot: { contains: q, mode: "insensitive" } },
            ...(norm ? [{ seals: { some: { number: norm } } }] : []),
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.cargoAccess.count({ where }),
    prisma.cargoAccess.findMany({
      where,
      include: { site: true, entryCheckpoint: true, exitCheckpoint: true, movementType: true, operationType: true, _count: { select: { seals: true } } },
      orderBy: { entryAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <>
      <PageHeader title="Registros de acceso" description="Transporte de carga: tractos, remolques, sellos e inspecciones." />
      <RecordsTabs current="/registros/carga" sp={sp} />
      <form className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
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
        <NativeSelect name="movimiento" defaultValue={sp.movimiento ?? ""} aria-label="Movimiento">
          <option value="">Todos los movimientos</option>
          {movements.map((m) => (
            <option key={m.code} value={m.code}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="estatus" defaultValue={sp.estatus ?? ""} aria-label="Estatus">
          <option value="">Todos los estatus</option>
          {Object.entries(ACCESS_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <Input name="q" defaultValue={sp.q} placeholder="Económico, placas, embarque, sello, chofer" />
        <Button type="submit">Filtrar</Button>
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Unidad</TableHead>
              <TableHead>Movimiento</TableHead>
              <TableHead>Entrada</TableHead>
              <TableHead>Salida</TableHead>
              <TableHead>Permanencia</TableHead>
              <TableHead>Estatus</TableHead>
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
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/registros/carga/${r.id}`} className="font-medium text-primary hover:underline">
                    {r.tractorEconomic ?? r.tractorPlate}
                    {r.entryTrailerEconomic ? ` / ${r.entryTrailerEconomic}` : ""}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {r.carrierSnapshot} · {r.driverName} · {r.site.name}
                  </div>
                </TableCell>
                <TableCell className="text-sm">
                  {r.movementType.name} · {r.operationType.name}
                  <div className="text-xs text-muted-foreground">
                    {[r.shipmentCode, r._count.seals ? `${r._count.seals} sello(s)` : null].filter(Boolean).join(" · ") || "—"}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">
                  {formatSiteDateTime(r.entryAt, r.site.timezone)}
                  <div className="text-xs text-muted-foreground">{r.entryCheckpoint.name}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">
                  {r.exitAt ? formatSiteDateTime(r.exitAt, r.site.timezone) : "—"}
                  {r.exitCheckpoint && <div className="text-xs text-muted-foreground">{r.exitCheckpoint.name}</div>}
                </TableCell>
                <TableCell className="tabular-nums">{r.status === "DENIED" ? "—" : formatDuration((r.exitAt ?? new Date()).getTime() - r.entryAt.getTime())}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[r.status]}>{ACCESS_STATUS[r.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination page={page} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} total={total} makeHref={pageHref("/registros/carga", sp)} />
    </>
  );
}
