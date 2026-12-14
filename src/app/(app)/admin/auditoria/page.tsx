import Link from "next/link";
import { Filter, ShieldCheck, ShieldX } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { verifyAuditChain } from "@/lib/audit";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { AUDIT_ACTION, label } from "@/lib/labels";
import { DEFAULT_TIMEZONE, formatSiteDateTime, siteDayRangeUtc } from "@/lib/time";

export const metadata = { title: "Bitácora de auditoría" };

type Search = { usuario?: string; accion?: string; entidad?: string; desde?: string; hasta?: string; page?: string; verificar?: string };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requirePagePermission("audit.view");
  const sp = await searchParams;
  const page = Math.max(Number(sp.page) || 1, 1);
  const pageSize = 50;
  const at: Prisma.DateTimeFilter = {};
  if (sp.desde && YMD.test(sp.desde)) at.gte = siteDayRangeUtc(sp.desde, DEFAULT_TIMEZONE).start;
  if (sp.hasta && YMD.test(sp.hasta)) at.lt = siteDayRangeUtc(sp.hasta, DEFAULT_TIMEZONE).end;
  const where: Prisma.AuditLogWhereInput = {
    ...(sp.accion ? { action: sp.accion } : {}),
    ...(sp.entidad ? { entityType: sp.entidad } : {}),
    ...(sp.usuario
      ? { user: { OR: [{ username: { contains: sp.usuario, mode: "insensitive" } }, { name: { contains: sp.usuario, mode: "insensitive" } }] } }
      : {}),
    ...(at.gte || at.lt ? { at } : {}),
  };
  const [rows, total, entities, verification] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { id: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { name: true, username: true } } },
    }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["entityType"], select: { entityType: true }, where: { entityType: { not: null } } }),
    sp.verificar ? verifyAuditChain(20000) : Promise.resolve(null),
  ]);
  const params = Object.fromEntries(Object.entries(sp).filter(([k, v]) => v && k !== "page" && k !== "verificar")) as Record<string, string>;

  return (
    <>
      <PageHeader
        title="Bitácora de auditoría"
        description="Registro inmutable de creación, edición, bajas, inicios de sesión y exportaciones. Horas en hora del centro (CDMX)."
        actions={
          <Link href={`/admin/auditoria?${new URLSearchParams({ ...params, verificar: "1" })}`} className={buttonVariants({ variant: "outline" })}>
            <ShieldCheck /> Verificar integridad
          </Link>
        }
      />
      {verification &&
        (verification.ok ? (
          <Alert variant="success" className="mb-4 flex items-center gap-2">
            <ShieldCheck /> Cadena íntegra: se verificaron {verification.checked.toLocaleString("es-MX")} registros recientes sin alteraciones.
          </Alert>
        ) : (
          <Alert variant="destructive" className="mb-4 flex items-center gap-2">
            <ShieldX /> Integridad comprometida a partir del registro #{verification.brokenAtId}. Escala de inmediato al Responsable de Seguridad.
          </Alert>
        ))}
      <Card className="mb-4 p-4">
        <form className="grid gap-3 md:grid-cols-6 md:items-end">
          <div className="space-y-1">
            <Label htmlFor="usuario">Usuario</Label>
            <Input id="usuario" name="usuario" defaultValue={sp.usuario} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="accion">Acción</Label>
            <NativeSelect id="accion" name="accion" defaultValue={sp.accion ?? ""}>
              <option value="">Todas</option>
              {Object.entries(AUDIT_ACTION).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="entidad">Entidad</Label>
            <NativeSelect id="entidad" name="entidad" defaultValue={sp.entidad ?? ""}>
              <option value="">Todas</option>
              {entities.map((e) => (
                <option key={e.entityType} value={e.entityType!}>
                  {e.entityType}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="desde">Desde</Label>
            <Input id="desde" name="desde" type="date" defaultValue={sp.desde} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="hasta">Hasta</Label>
            <Input id="hasta" name="hasta" type="date" defaultValue={sp.hasta} />
          </div>
          <Button type="submit" variant="secondary">
            <Filter /> Filtrar
          </Button>
        </form>
      </Card>
      <Card className="p-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Fecha y hora</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead>Acción</TableHead>
              <TableHead>Entidad</TableHead>
              <TableHead>IP</TableHead>
              <TableHead>Detalle</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id.toString()} className="align-top">
                <TableCell className="font-mono text-xs">{r.id.toString()}</TableCell>
                <TableCell className="whitespace-nowrap text-xs">{formatSiteDateTime(r.at, DEFAULT_TIMEZONE)}</TableCell>
                <TableCell className="text-xs">{r.user ? `${r.user.name} (${r.user.username})` : "Sistema"}</TableCell>
                <TableCell>
                  <Badge variant={r.action === "LOGIN_FAILED" || r.action === "DELETE" ? "destructive" : r.action === "LOGIN" ? "success" : "secondary"}>
                    {label(AUDIT_ACTION, r.action)}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">
                  {r.entityType ?? "—"}
                  {r.entityId && <span className="block font-mono text-[10px] text-muted-foreground">{r.entityId}</span>}
                </TableCell>
                <TableCell className="font-mono text-xs">{r.ip ?? "—"}</TableCell>
                <TableCell className="max-w-md text-xs">
                  {(r.before || r.after) && (
                    <details>
                      <summary className="cursor-pointer text-primary">Ver cambios</summary>
                      <div className="mt-2 grid gap-2 md:grid-cols-2">
                        <pre className="overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(r.before, null, 1) ?? "—"}</pre>
                        <pre className="overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(r.after, null, 1) ?? "—"}</pre>
                      </div>
                    </details>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination
          page={page}
          pages={Math.max(1, Math.ceil(total / pageSize))}
          total={total}
          makeHref={(p) => `/admin/auditoria?${new URLSearchParams({ ...params, page: String(p) })}`}
        />
      </Card>
    </>
  );
}
