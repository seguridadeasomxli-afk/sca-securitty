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
import { ALERT_STATUS_VARIANT, SEVERITY_VARIANT } from "@/lib/alerts/variants";
import { ALERT_SEVERITY, ALERT_STATUS, ALERT_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { PAGE_SIZE, pageHref, recordFilters } from "../registros/filters";

export const metadata = { title: "Alertas" };
export const dynamic = "force-dynamic";

type SP = { sitio?: string; desde?: string; hasta?: string; estatus?: string; severidad?: string; tipo?: string; q?: string; page?: string };

export default async function AlertasPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePagePermission("alerts.view");
  const sp = await searchParams;
  const { sites, siteIds, range, page } = await recordFilters(user, sp);
  // Por omisión se ven las pendientes (abiertas y en atención)
  const status = sp.estatus === "todas" ? undefined : sp.estatus && ALERT_STATUS[sp.estatus] ? [sp.estatus] : ["OPEN", "ACKNOWLEDGED"];
  const where: Prisma.AlertWhereInput = {
    siteId: { in: siteIds },
    createdAt: range,
    ...(status ? { status: { in: status as Prisma.EnumAlertStatusFilter["in"] } } : {}),
    ...(sp.severidad && ALERT_SEVERITY[sp.severidad] ? { severity: sp.severidad as Prisma.EnumAlertSeverityFilter["equals"] } : {}),
    ...(sp.tipo && ALERT_TYPE[sp.tipo] ? { type: sp.tipo as Prisma.EnumAlertTypeFilter["equals"] } : {}),
    ...(sp.q?.trim() ? { title: { contains: sp.q.trim(), mode: "insensitive" } } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.alert.count({ where }),
    prisma.alert.findMany({
      where,
      include: { site: true, checkpoint: true, acknowledgedBy: true, resolvedBy: true },
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const now = Date.now();

  return (
    <>
      <PageHeader title="Alertas" description="Atención y resolución de alertas: quién la atendió, cuándo y cómo se resolvió." />
      <form className="mb-4 grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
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
        <NativeSelect name="estatus" defaultValue={sp.estatus ?? ""} aria-label="Estatus">
          <option value="">Pendientes</option>
          {Object.entries(ALERT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
          <option value="todas">Todas</option>
        </NativeSelect>
        <NativeSelect name="severidad" defaultValue={sp.severidad ?? ""} aria-label="Severidad">
          <option value="">Toda severidad</option>
          {Object.entries(ALERT_SEVERITY).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="tipo" defaultValue={sp.tipo ?? ""} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {Object.entries(ALERT_TYPE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <Input name="q" defaultValue={sp.q} placeholder="Buscar en el título" />
        <Button type="submit">Filtrar</Button>
      </form>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Alerta</TableHead>
              <TableHead>Sitio / caseta</TableHead>
              <TableHead>Generada</TableHead>
              <TableHead>Atención</TableHead>
              <TableHead>Estatus</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  Sin alertas con esos filtros.
                </TableCell>
              </TableRow>
            )}
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Badge variant={SEVERITY_VARIANT[a.severity]}>{ALERT_SEVERITY[a.severity]}</Badge>
                    <Link href={`/alertas/${a.id}`} className="font-medium text-primary hover:underline">
                      {a.title}
                    </Link>
                  </div>
                  <div className="text-xs text-muted-foreground">{ALERT_TYPE[a.type]}</div>
                </TableCell>
                <TableCell className="text-sm">
                  {a.site.name}
                  <div className="text-xs text-muted-foreground">{a.checkpoint?.name ?? "—"}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm tabular-nums">
                  {formatSiteDateTime(a.createdAt, a.site.timezone)}
                  {a.status !== "RESOLVED" && <div className="text-xs text-muted-foreground">hace {formatDuration(now - a.createdAt.getTime())}</div>}
                </TableCell>
                <TableCell className="text-sm">
                  {a.resolvedBy ? `Resolvió ${a.resolvedBy.name}` : a.acknowledgedBy ? `Atiende ${a.acknowledgedBy.name}` : "—"}
                  {a.acknowledgedAt && <div className="text-xs text-muted-foreground">respuesta en {formatDuration(a.acknowledgedAt.getTime() - a.createdAt.getTime())}</div>}
                </TableCell>
                <TableCell>
                  <Badge variant={ALERT_STATUS_VARIANT[a.status]}>{ALERT_STATUS[a.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Pagination page={page} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} total={total} makeHref={pageHref("/alertas", sp)} />
    </>
  );
}
