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
import { ACCESS_STATUS, VEHICLE_CATEGORY } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { normalizePlate } from "@/lib/vehicles/rules";
import { LIGHT_CATEGORIES } from "@/lib/vehicles/schemas";
import { PAGE_SIZE, STATUS_VARIANT, pageHref, recordFilters } from "../filters";
import { RecordsTabs } from "../records-tabs";

export const metadata = { title: "Registros de vehículos" };
export const dynamic = "force-dynamic";

type SP = { sitio?: string; desde?: string; hasta?: string; categoria?: string; estatus?: string; q?: string; page?: string };

export default async function VehicleRecordsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePagePermission("records.view");
  const sp = await searchParams;
  const { sites, siteIds, range, page } = await recordFilters(user, sp);
  const q = sp.q?.trim();
  const where: Prisma.VehicleAccessWhereInput = {
    deletedAt: null,
    siteId: { in: siteIds },
    entryAt: range,
    ...((LIGHT_CATEGORIES as readonly string[]).includes(sp.categoria ?? "") ? { category: sp.categoria as (typeof LIGHT_CATEGORIES)[number] } : {}),
    ...(sp.estatus && ACCESS_STATUS[sp.estatus] ? { status: sp.estatus as Prisma.EnumAccessStatusFilter["equals"] } : {}),
    ...(q
      ? {
          OR: [
            ...(normalizePlate(q) ? [{ plate: { contains: normalizePlate(q) } }] : []),
            { driverName: { contains: q, mode: "insensitive" } },
            { make: { contains: q, mode: "insensitive" } },
            { occupantNames: { has: q } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.vehicleAccess.count({ where }),
    prisma.vehicleAccess.findMany({
      where,
      include: { site: true, entryCheckpoint: true, exitCheckpoint: true },
      orderBy: { entryAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  return (
    <>
      <PageHeader title="Registros de acceso" description="Vehículos ligeros: visitantes, proveedores, contratistas y empleados." />
      <RecordsTabs current="/registros/vehiculos" sp={sp} />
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
        <NativeSelect name="categoria" defaultValue={sp.categoria ?? ""} aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {LIGHT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {VEHICLE_CATEGORY[c]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="estatus" defaultValue={sp.estatus ?? ""} aria-label="Estatus">
          <option value="">Todos los estatus</option>
          {["OPEN", "CLOSED", "DENIED"].map((k) => (
            <option key={k} value={k}>
              {ACCESS_STATUS[k]}
            </option>
          ))}
        </NativeSelect>
        <Input name="q" defaultValue={sp.q} placeholder="Placas, conductor o marca" />
        <Button type="submit">Filtrar</Button>
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Vehículo</TableHead>
              <TableHead>Sitio</TableHead>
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
                  <Link href={`/registros/vehiculos/${r.id}`} className="font-mono font-medium text-primary hover:underline">
                    {r.plate}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {VEHICLE_CATEGORY[r.category]} · {[r.make, r.model, r.color].filter(Boolean).join(" ")} · {r.driverName}
                    {r.occupantCount > 1 ? ` +${r.occupantCount - 1}` : ""}
                  </div>
                </TableCell>
                <TableCell>{r.site.name}</TableCell>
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
      <Pagination page={page} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} total={total} makeHref={pageHref("/registros/vehiculos", sp)} />
    </>
  );
}
