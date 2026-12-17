import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";
import { ReviewButtons } from "../row-actions";

export const metadata = { title: "Aprobaciones de configuración" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, { text: string; variant: "warning" | "success" | "destructive" }> = {
  PENDING: { text: "Pendiente", variant: "warning" },
  APPLIED: { text: "Aplicada", variant: "success" },
  REJECTED: { text: "Rechazada", variant: "destructive" },
};

export default async function ApprovalsPage() {
  const user = await requirePagePermission("config.view");
  const scope = user.siteIds ? { OR: [{ siteId: { in: user.siteIds } }, { requestedById: user.id }] } : {};
  const [rows, settings] = await Promise.all([
    prisma.configChangeRequest.findMany({
      where: scope,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { requestedBy: { select: { name: true } }, reviewedBy: { select: { name: true } } },
    }),
    getSettings(),
  ]);
  const approver = can(user, "config.approve");
  return (
    <>
      <PageHeader
        title="Aprobaciones de configuración"
        description="Con la doble aprobación activa (Configuración → Parámetros), desactivar un módulo espera la autorización de otra persona. Nadie aprueba su propia solicitud."
        actions={
          <Link href="/admin/modulos" className={buttonVariants({ variant: "outline" })}>
            Volver a módulos
          </Link>
        }
      />
      {(settings["config.dualApproval"] as string) !== "si" && (
        <Alert className="mb-4">La doble aprobación está apagada: los cambios se aplican al guardar.</Alert>
      )}
      <Card>
        <Table data-testid="config-requests">
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Solicitó</TableHead>
              <TableHead>Cambio</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center text-muted-foreground">
                  Sin solicitudes.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{formatSiteDateTime(r.createdAt, DEFAULT_TIMEZONE)}</TableCell>
                <TableCell>{r.requestedBy.name}</TableCell>
                <TableCell className="max-w-md text-sm">{r.summary}</TableCell>
                <TableCell className="max-w-xs text-sm">{r.reason}</TableCell>
                <TableCell>
                  <Badge variant={STATUS[r.status]?.variant ?? "warning"}>{STATUS[r.status]?.text ?? r.status}</Badge>
                  {r.reviewedBy && <div className="text-xs text-muted-foreground">{r.reviewedBy.name}{r.reviewNote ? ` · ${r.reviewNote}` : ""}</div>}
                </TableCell>
                <TableCell>
                  {r.status === "PENDING" && approver && r.requestedById !== user.id && <ReviewButtons requestId={r.id} />}
                  {r.status === "PENDING" && r.requestedById === user.id && <span className="text-xs text-muted-foreground">Espera a otro aprobador</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
