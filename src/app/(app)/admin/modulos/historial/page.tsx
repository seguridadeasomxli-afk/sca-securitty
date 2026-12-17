import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requirePagePermission } from "@/lib/auth/session";
import { configHistory, configTargets, LEVEL_NAME } from "@/lib/modules/admin";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";
import { RevertButton } from "../row-actions";

export const metadata = { title: "Historial de configuración" };
export const dynamic = "force-dynamic";

const ACTION: Record<string, string> = { SET: "Cambio", CLEAR: "Heredar", REVERT: "Reversión", TEMPLATE: "Plantilla", COPY: "Copia", APPROVED_REQUEST: "Aprobado" };

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ modulo?: string }> }) {
  const user = await requirePagePermission("config.view");
  const sp = await searchParams;
  const moduleFilter = sp.modulo && /^[a-z0-9_.]{1,60}$/.test(sp.modulo) ? sp.modulo : undefined;
  const [rows, targets] = await Promise.all([configHistory(user, { module: moduleFilter, take: 200 }), configTargets(user)]);
  const label = new Map(targets.map((t) => [`${t.level}:${t.id}`, t.label]));
  const manage = can(user, "config.manage");
  return (
    <>
      <PageHeader
        title="Historial de configuración"
        description="Cada cambio queda registrado (quién, cuándo, antes, después y motivo) y no se puede borrar. Revertir crea un cambio nuevo."
        actions={
          <Link href="/admin/modulos" className={buttonVariants({ variant: "outline" })}>
            Volver a módulos
          </Link>
        }
      />
      <Card className="mb-4 p-4">
        <form className="flex items-end gap-2">
          <label className="space-y-1 text-sm">
            <span className="font-medium">Módulo (clave)</span>
            <Input name="modulo" defaultValue={moduleFilter ?? ""} placeholder="p. ej. pedestrian" />
          </label>
          <button className={buttonVariants({ variant: "secondary" })}>Filtrar</button>
        </form>
      </Card>
      <Card>
        <Table data-testid="config-history">
          <TableHeader>
            <TableRow>
              <TableHead>Fecha y hora</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead>Módulo</TableHead>
              <TableHead>Objetivo</TableHead>
              <TableHead>Antes → después</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground">
                  Sin cambios registrados.
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap">{formatSiteDateTime(r.at, DEFAULT_TIMEZONE)}</TableCell>
                <TableCell>{r.user}</TableCell>
                <TableCell>
                  {r.moduleName}
                  <div className="text-xs text-muted-foreground">{r.moduleKey}</div>
                </TableCell>
                <TableCell>
                  {LEVEL_NAME[r.level]}
                  <div className="text-xs text-muted-foreground">{label.get(`${r.level}:${r.targetId}`) ?? r.targetId}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge variant="outline">{ACTION[r.action] ?? r.action}</Badge> {r.before} → {r.after}
                </TableCell>
                <TableCell className="max-w-xs text-sm">{r.reason}</TableCell>
                <TableCell>{manage && r.revertible && label.has(`${r.level}:${r.targetId}`) && <RevertButton changeId={r.id} />}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
