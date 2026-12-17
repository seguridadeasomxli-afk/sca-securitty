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
import { prisma, withSiteScope } from "@/lib/db";
import { resolveSiteFilter } from "@/lib/rbac/scope";
import { ACCESS_STATUS, PERSON_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime, siteDayRangeUtc } from "@/lib/time";
import { RecordsTabs } from "./records-tabs";
import { customFieldFilter } from "@/lib/custom-fields/service";

export const metadata = { title: "Registros de acceso" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const STATUS_VARIANT = { OPEN: "success", CLOSED: "secondary", DENIED: "destructive", EXIT_BLOCKED: "warning" } as const;

type SP = { sitio?: string; desde?: string; hasta?: string; tipo?: string; estatus?: string; q?: string; campo?: string; valor?: string; page?: string };

export default async function RegistrosPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePagePermission("records.view");
  const sp = await searchParams;
  const sites = await prisma.site.findMany({
    where: { deletedAt: null, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
  });
  const siteIds = resolveSiteFilter(user, sp.sitio) ?? sites.map((s) => s.id);
  const tz = sites.find((s) => s.id === sp.sitio)?.timezone ?? sites[0]?.timezone ?? "America/Mexico_City";
  const ymd = /^\d{4}-\d{2}-\d{2}$/;

  const where: Prisma.AccessRecordWhereInput = {
    deletedAt: null,
    siteId: { in: siteIds },
    ...(sp.tipo && PERSON_TYPE[sp.tipo] ? { personType: sp.tipo as Prisma.EnumPersonTypeFilter["equals"] } : {}),
    ...(sp.estatus && ACCESS_STATUS[sp.estatus] ? { status: sp.estatus as Prisma.EnumAccessStatusFilter["equals"] } : {}),
    entryAt: {
      ...(sp.desde && ymd.test(sp.desde) ? { gte: siteDayRangeUtc(sp.desde, tz).start } : {}),
      ...(sp.hasta && ymd.test(sp.hasta) ? { lt: siteDayRangeUtc(sp.hasta, tz).end } : {}),
    },
    ...(sp.q?.trim()
      ? {
          OR: [
            { fullNameSnapshot: { contains: sp.q.trim(), mode: "insensitive" } },
            { companySnapshot: { contains: sp.q.trim(), mode: "insensitive" } },
            { idNumber: { contains: sp.q.trim().toUpperCase() } },
            { badge: { folio: { equals: sp.q.trim(), mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const page = Math.max(1, Number(sp.page) || 1);
  // Campos personalizados (C7): búsqueda exacta, solo campos sin datos personales (índice GIN)
  const searchable = await prisma.customFieldDefinition.findMany({ where: { entity: "ACCESS_RECORD", personalData: false, type: { in: ["TEXT", "LIST", "NUMBER"] } }, orderBy: { label: "asc" }, select: { key: true, label: true } });
  const byCustom = await withSiteScope(user.siteIds, () => customFieldFilter("ACCESS_RECORD", sp.campo, sp.valor, siteIds));
  if (byCustom) Object.assign(where, byCustom);
  const [total, rows] = await withSiteScope(user.siteIds, () => Promise.all([
    prisma.accessRecord.count({ where }),
    prisma.accessRecord.findMany({
      where,
      include: { site: true, badge: true, entryCheckpoint: true, exitCheckpoint: true, hostEmployee: true },
      orderBy: { entryAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (p: number) => `/registros?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v)), page: String(p) })}`;

  return (
    <>
      <PageHeader title="Registros de acceso" description="Entradas y salidas de personas. Horas en la zona horaria de cada sitio." />
      <RecordsTabs current="/registros" sp={sp} />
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
        <NativeSelect name="tipo" defaultValue={sp.tipo ?? ""} aria-label="Tipo de persona">
          <option value="">Todos los tipos</option>
          {Object.entries(PERSON_TYPE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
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
        <Input name="q" defaultValue={sp.q} placeholder="Nombre, empresa, gafete o ID completo" />
        {searchable.length > 0 && (
          <>
            <NativeSelect name="campo" defaultValue={sp.campo ?? ""} aria-label="Campo adicional">
              <option value="">Campo adicional…</option>
              {searchable.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </NativeSelect>
            <Input name="valor" defaultValue={sp.valor} placeholder="Valor exacto" aria-label="Valor del campo adicional" />
          </>
        )}
        <Button type="submit">Filtrar</Button>
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Persona</TableHead>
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
                  <Link href={`/registros/${r.id}`} className="font-medium text-primary hover:underline">
                    {r.fullNameSnapshot}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    {PERSON_TYPE[r.personType]}
                    {r.companySnapshot ? ` · ${r.companySnapshot}` : ""}
                    {r.badge ? ` · Gafete ${r.badge.folio}` : ""}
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
                <TableCell className="tabular-nums">
                  {r.status === "DENIED" ? "—" : formatDuration((r.exitAt ?? new Date()).getTime() - r.entryAt.getTime())}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[r.status]}>{ACCESS_STATUS[r.status]}</Badge>
                  {r.badgeReturned === false && (
                    <Badge variant="warning" className="ml-1">
                      Gafete no devuelto
                    </Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination page={page} pages={pages} total={total} makeHref={href} />
    </>
  );
}
