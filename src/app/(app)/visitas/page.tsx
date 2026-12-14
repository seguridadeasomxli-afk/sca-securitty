import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCurrentUser } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { visitScope } from "@/lib/visits/service";
import { VISIT_STATUS } from "@/lib/labels";
import { formatSiteDateTime, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";

export const metadata = { title: "Visitas y citas" };
export const dynamic = "force-dynamic";

const STATUS_VARIANT = { SCHEDULED: "default", ARRIVED: "success", COMPLETED: "secondary", CANCELLED: "outline", EXPIRED: "outline" } as const;

export default async function VisitasPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.permissions.has("visit.preregister") && !user.permissions.has("visit.preregister.any")) redirect("/sin-acceso");
  const { ver } = await searchParams;
  const past = ver === "anteriores";
  const now = new Date();
  const scope = await visitScope(user);
  const visits = await prisma.visit.findMany({
    where: { AND: [scope, past ? { scheduledEnd: { lt: now } } : { scheduledEnd: { gte: now } }] },
    include: { site: true, hostEmployee: true, company: true },
    orderBy: { scheduledStart: past ? "desc" : "asc" },
    take: 100,
  });

  return (
    <>
      <PageHeader
        title="Visitas y citas"
        description="Pre-registra a tus visitantes: reciben un QR por correo y en caseta solo se escanea, se valida la identidad y se asigna gafete."
        actions={
          <Link href="/visitas/nueva" className={buttonVariants({ size: "lg" })}>
            <Plus /> Nueva cita
          </Link>
        }
      />
      <div className="mb-4 flex gap-2">
        <Link href="/visitas" className={cn(buttonVariants({ variant: past ? "outline" : "default", size: "sm" }))}>
          Próximas y en curso
        </Link>
        <Link href="/visitas?ver=anteriores" className={cn(buttonVariants({ variant: past ? "default" : "outline", size: "sm" }))}>
          Anteriores
        </Link>
      </div>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Visitante</TableHead>
              <TableHead>Anfitrión</TableHead>
              <TableHead>Sitio</TableHead>
              <TableHead>Horario (hora local)</TableHead>
              <TableHead>Estatus</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visits.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  {past ? "Sin citas anteriores." : "No hay citas próximas. Crea una con «Nueva cita»."}
                </TableCell>
              </TableRow>
            )}
            {visits.map((v) => (
              <TableRow key={v.id}>
                <TableCell>
                  <Link href={`/visitas/${v.id}`} className="font-medium text-primary hover:underline">
                    {v.visitorName}
                  </Link>
                  <div className="text-xs text-muted-foreground">{v.company?.legalName ?? v.visitorCompanyName ?? "—"}</div>
                </TableCell>
                <TableCell>{v.hostEmployee.fullName}</TableCell>
                <TableCell>{v.site.name}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">
                  {formatSiteDateTime(v.scheduledStart, v.site.timezone)}–{formatSiteTime(v.scheduledEnd, v.site.timezone)}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[v.status]}>{VISIT_STATUS[v.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
